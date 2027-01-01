"use client";

import { useReducer, useEffect, useCallback, useState, useSyncExternalStore, Suspense } from "react";
import dynamic from "next/dynamic";
import { useLanguage } from "@/context/LanguageContext";
import { requestNotificationPermission, showNotification } from "@/utils/notification";
import { getGazaDateParts } from "@/lib/dates";
import { isSignedOut, loginHref } from "@/lib/clientSession";
import { confirmAction } from "@/lib/confirmAction";
import type { Localized, TrackedMeal } from "@/lib/types";
import type { NewMealInput } from "@/components/mealTracker/AddMealForm";

import { 
  addMealAction, 
  getMealsAction, 
  deleteMealAction, 
  getMonthlyStatsAction,
  setCalorieGoalAction 
} from "@/app/actions/mealActions";

const ProgressCard = dynamic(() => import("@/components/mealTracker/ProgressCard"), { 
  ssr: false,
  loading: () => <div className="h-40 bg-paper-deep rounded-lg" /> 
});
const AddMealForm = dynamic(() => import("@/components/mealTracker/AddMealForm"), { 
  ssr: false 
});
const MealList = dynamic(() => import("@/components/mealTracker/MealList"), { 
  ssr: false 
});

interface MonthlyStats {
  avgCalories: number;
  commitmentDays: number;
  totalMeals: number;
  goal?: number;
}

interface TrackerState {
  meals: TrackedMeal[];
  calories: number;
  monthlyStats: MonthlyStats;
  loading: boolean;
}

type TrackerAction =
  | { type: "HYDRATE_DATA"; payload: { meals: TrackedMeal[]; calories: number } }
  | { type: "SET_MONTHLY_STATS"; payload: MonthlyStats }
  | { type: "ADD_MEAL_OPTIMISTIC"; payload: TrackedMeal }
  | { type: "REPLACE_MEAL_ID"; payload: { oldId: string | number; newMeal: TrackedMeal } }
  | { type: "DELETE_MEAL"; payload: string | number }
  | { type: "ROLLBACK_MEALS"; payload: { meals: TrackedMeal[]; calories: number } };

type Problem = "load" | "add" | "delete" | "signin";

const PROBLEMS: Record<Problem, Localized> = {
  signin: {
    ar: "انتهت جلستك. سجّل الدخول من جديد ثم أعد المحاولة.",
    en: "Your session has ended. Sign in again, then retry.",
  },
  load: {
    ar: "تعذّر تحميل وجباتك. تأكد من الاتصال ثم حاول مرة أخرى.",
    en: "Could not load your meals. Check your connection and try again.",
  },
  add: {
    ar: "لم تُحفظ الوجبة. تأكد من الاتصال ثم أضفها مرة أخرى.",
    en: "The meal was not saved. Check your connection and add it again.",
  },
  delete: {
    ar: "لم تُحذف الوجبة. تأكد من الاتصال ثم حاول مرة أخرى.",
    en: "The meal was not deleted. Check your connection and try again.",
  },
};

const initialState: TrackerState = { 
  meals: [], 
  calories: 0, 
  monthlyStats: { avgCalories: 0, commitmentDays: 0, totalMeals: 0 },
  loading: true 
};

function reducer(state: TrackerState, action: TrackerAction): TrackerState {
  switch (action.type) {
    case "HYDRATE_DATA":
      return { 
        ...state, 
        meals: action.payload.meals, 
        calories: action.payload.calories,
        loading: false 
      };
    case "SET_MONTHLY_STATS": 
      return { ...state, monthlyStats: action.payload };
    
    case "ADD_MEAL_OPTIMISTIC":
      return { 
        ...state, 
        meals: [action.payload, ...state.meals], 
        calories: state.calories + action.payload.calories, 
      };

    case "REPLACE_MEAL_ID":
      return {
        ...state,
        meals: state.meals.map(m => m.id === action.payload.oldId ? action.payload.newMeal : m)
      };

    case "DELETE_MEAL": {
      const updatedMeals = state.meals.filter(m => m.id !== action.payload);
      return { 
        ...state, 
        meals: updatedMeals, 
        calories: updatedMeals.reduce((s, m) => s + (Number(m.calories) || 0), 0) 
      };
    }

    case "ROLLBACK_MEALS":
      return { ...state, meals: action.payload.meals, calories: action.payload.calories };

    default: return state;
  }
}

function TrackerContent() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const [goal, setGoal] = useState(2000);
  const [problem, setProblem] = useState<Problem | null>(null);
  const { lang } = useLanguage();

  // The actions read the session themselves, so there is no separate auth call that could leave the
  // page waiting: every outcome ends in data or in a message with a way to try again.
  const loadData = useCallback(async () => {
    try {
      const { year, month } = getGazaDateParts();
      const [mealsRes, statsRes] = await Promise.all([
        getMealsAction(),
        getMonthlyStatsAction(null, year, month)
      ]);

      if (!mealsRes.success || !mealsRes.meals) {
        setProblem((await isSignedOut()) ? "signin" : "load");
        return;
      }
      dispatch({ 
        type: "HYDRATE_DATA", 
        payload: { 
          meals: mealsRes.meals, 
          calories: mealsRes.meals.reduce((s, m) => s + (Number(m.calories) || 0), 0) 
        } 
      });
      setProblem((p) => (p === "load" ? null : p));

      if (statsRes.success && statsRes.stats) {
        dispatch({ type: "SET_MONTHLY_STATS", payload: statsRes.stats });
        if (statsRes.stats.goal) setGoal(statsRes.stats.goal);
      }
    } catch (error) {
      console.error(error);
      setProblem((await isSignedOut()) ? "signin" : "load");
    }
  }, []);

  useEffect(() => {
    // Deferred so the state updates inside loadData are not synchronous in the effect body.
    void Promise.resolve().then(loadData);
  }, [loadData]);

  // Saves first. Resolves to false when the meal was not saved, so the form can give the input back.
  const handleAddMeal = useCallback(async (mealData: NewMealInput) => {
    const tempId = Date.now();
    const optimisticMeal: TrackedMeal = { 
      id: tempId, 
      foodName: mealData.name, 
      mealType: mealData.option, 
      calories: Number(mealData.calories),
      isOptimistic: true 
    };

    setProblem(null);
    dispatch({ type: "ADD_MEAL_OPTIMISTIC", payload: optimisticMeal });

    try {
      const result = await addMealAction({
        mealType: optimisticMeal.mealType ?? "",
        foodName: optimisticMeal.foodName,
        calories: optimisticMeal.calories
      });
      if (!result.success || !result.meal) throw new Error(result.error);
      dispatch({ type: "REPLACE_MEAL_ID", payload: { oldId: tempId, newMeal: result.meal } });
    } catch (error) {
      console.error(error);
      dispatch({ type: "DELETE_MEAL", payload: tempId });
      setProblem((await isSignedOut()) ? "signin" : "add");
      return false;
    }

    // Not awaited: an unanswered permission prompt must not hold anything up.
    void (async () => {
      try {
        // Asked here, in response to the user's click, rather than on page load (Lighthouse best practice).
        if (typeof Notification !== "undefined" && Notification.permission === "default") {
          await requestNotificationPermission();
        }
        showNotification(lang === "ar" ? "تمت الإضافة" : "Added", mealData.name);
      } catch (error) {
        console.warn("Notification not shown:", error);
      }
    })();
    await loadData();
    return true;
  }, [loadData, lang]);

  const handleDeleteMeal = async (id: string | number) => {
    const name = state.meals.find((m) => m.id === id)?.foodName ?? "";
    const sure = await confirmAction(lang === "ar"
      ? { title: `حذف "${name}"؟`, confirm: "احذف", cancel: "تراجع" }
      : { title: `Delete "${name}"?`, confirm: "Delete", cancel: "Keep it" });
    if (!sure) return;
    const originalMeals = state.meals;
    const originalCalories = state.calories;

    setProblem(null);
    dispatch({ type: "DELETE_MEAL", payload: id });

    try {
      const result = await deleteMealAction(String(id));
      if (!result.success) throw new Error(result.error);
    } catch (error) {
      console.error(error);
      dispatch({ type: "ROLLBACK_MEALS", payload: { meals: originalMeals, calories: originalCalories } });
      setProblem((await isSignedOut()) ? "signin" : "delete");
      return;
    }
    await loadData();
  };

  const handleGoalChange = useCallback(async (value: string) => {
    try {
      const result = await setCalorieGoalAction(value);
      if (result?.success && result.goal) {
        setGoal(result.goal);
        await loadData();
      }
      return result;
    } catch (error) {
      console.error(error);
      if (await isSignedOut()) setProblem("signin");
      return { success: false };
    }
  }, [loadData]);

  if (!mounted) return <div className="min-h-screen bg-[var(--color-primary-light)]" />;

  return (
    <div className="max-w-6xl mx-auto pb-20 px-5 md:px-8">
      <h1 className="text-3xl md:text-4xl font-medium mt-10 mb-8 text-ink">
        {lang === "ar" ? "متابعة الوجبات" : "Meal tracker"}
      </h1>

      {problem && (
        <div role="alert" className="surface p-4 mb-6 flex flex-wrap items-center justify-between gap-3">
          <p className="text-clay-700 font-medium">{PROBLEMS[problem][lang]}</p>
          {problem === "signin" && (
            <a href={loginHref(lang)} className="btn btn-primary min-h-11">
              {lang === "ar" ? "تسجيل الدخول" : "Sign in"}
            </a>
          )}
          {problem === "load" && (
            <button type="button" className="btn btn-quiet min-h-11" onClick={() => { setProblem(null); void loadData(); }}>
              {lang === "ar" ? "حاول مرة أخرى" : "Try again"}
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-10 items-start">
        <ProgressCard calories={state.calories} goal={goal} onGoalChange={handleGoalChange} />
        {/* نمرر دالة الإضافة فقط، الفورم سيهتم بحالته الخاصة */}
        <AddMealForm onAdd={handleAddMeal} />
      </div>

      <div className="mt-12">
        {state.loading ? (
          problem === null && (
            <p role="status" className="text-ink-mute">{lang === "ar" ? "جارٍ تحميل وجباتك..." : "Loading your meals..."}</p>
          )
        ) : (
          <MealList meals={state.meals} onDelete={handleDeleteMeal} />
        )}
      </div>
    </div>
  );
}

export default function TrackerPage() {
  return (
    <div className="min-h-screen bg-[var(--color-primary-light)]">
      <Suspense fallback={<div className="flex justify-center items-center h-screen text-ink-mute">...</div>}>
        <TrackerContent />
      </Suspense>
    </div>
  );
}