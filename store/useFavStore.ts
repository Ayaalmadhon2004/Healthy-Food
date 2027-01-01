import { create } from "zustand";
import { persist } from "zustand/middleware";

// A favorite recipe as shown in the UI (the recipe fields plus its id).
export interface FavItem {
  id: number | string;
  [key: string]: unknown;
}

interface FavState {
  favItems: FavItem[];
  // Recipes saved while signed out. Only these are uploaded at sign-in; everything else in favItems is a
  // copy of an account's list, which must not be sent back (it could undo a removal made elsewhere).
  guestIds: number[];
  isFavOpen: boolean;
  openFav: () => void;
  closeFav: () => void;
  setFavItems: (items: FavItem[]) => void;
  // Resolves to false when the server could not save the change and it was undone.
  toggleFavorite: (meal: FavItem, userId?: string | null) => Promise<boolean>;
  // Takes the account's list after sign-in and adds what was saved as a guest.
  syncWithAccount: (serverItems: FavItem[]) => Promise<void>;
  clearAllFavorites: () => void;
}

// Requests for one recipe go out one after another, so a double tap cannot reach the server reversed.
const queue = new Map<number, Promise<number>>();

function sendFavorite(recipeId: number, favorite: boolean): Promise<number> {
  const next = (queue.get(recipeId) ?? Promise.resolve(0)).then(() => postFavorite(recipeId, favorite));
  queue.set(recipeId, next);
  return next;
}

// Says what the result should be rather than "toggle", so a repeated request changes nothing.
async function postFavorite(recipeId: number, favorite: boolean): Promise<number> {
  try {
    const response = await fetch("/api/favorites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recipeId, favorite }),
    });
    return response.status;
  } catch (error) {
    console.error("Favorite sync failed:", error instanceof Error ? error.message : error);
    return 0;
  }
}

const without = <T,>(list: T[], keep: (item: T) => boolean): T[] => list.filter(keep);

// Latest click per recipe: an older request that fails must not undo a newer choice.
const latestClick = new Map<number, number>();

export const useFavStore = create<FavState>()(
  persist(
    (set, get) => ({
      favItems: [],
      guestIds: [],
      isFavOpen: false,

      openFav: () => set({ isFavOpen: true }),
      closeFav: () => set({ isFavOpen: false }),
      setFavItems: (items) => set({ favItems: items }),

      // Updates the UI right away, then tells the server (which identifies the user from the session).
      toggleFavorite: async (meal, userId) => {
        const mealId = Number(meal.id);
        const previous = get().favItems.find((item) => Number(item.id) === mealId);
        const add = !previous;
        const click = (latestClick.get(mealId) ?? 0) + 1;
        latestClick.set(mealId, click);

        set({
          favItems: add ? [...get().favItems, meal] : without(get().favItems, (i) => Number(i.id) !== mealId),
          guestIds: without(get().guestIds, (id) => id !== mealId),
        });
        const markAsGuest = () => {
          if (add) set({ guestIds: [...without(get().guestIds, (id) => id !== mealId), mealId] });
        };

        if (!userId) {
          markAsGuest();
          return true;
        }

        const status = await sendFavorite(mealId, add);
        if (status >= 200 && status < 300) return true;
        if (latestClick.get(mealId) !== click) return true;
        // The session ended without us noticing: keep the choice on this device.
        if (status === 401) {
          markAsGuest();
          return true;
        }
        const rest = without(get().favItems, (i) => Number(i.id) !== mealId);
        set({ favItems: previous ? [...rest, previous] : rest });
        return false;
      },

      syncWithAccount: async (serverItems) => {
        // `persist` is absent where there is no storage (server, tests).
        if (useFavStore.persist && !useFavStore.persist.hasHydrated()) await useFavStore.persist.rehydrate();
        const onServer = new Set(serverItems.map((i) => Number(i.id)));
        const { favItems, guestIds } = get();
        const pending = favItems.filter((i) => guestIds.includes(Number(i.id)) && !onServer.has(Number(i.id)));
        set({ favItems: [...serverItems, ...pending], guestIds: pending.map((i) => Number(i.id)) });

        await Promise.all(
          pending.map(async (item) => {
            const id = Number(item.id);
            const status = await sendFavorite(id, true);
            if (status >= 200 && status < 300) {
              set({ guestIds: without(get().guestIds, (g) => g !== id) });
            } else if (status === 404) {
              // The recipe no longer exists.
              set({
                guestIds: without(get().guestIds, (g) => g !== id),
                favItems: without(get().favItems, (i) => Number(i.id) !== id),
              });
            }
            // Anything else stays marked and is tried again at the next sync.
          }),
        );
      },

      clearAllFavorites: () => set({ favItems: [], guestIds: [] }),
    }),
    {
      name: "nutriflow-favs",
      version: 1,
      // Lists stored before guestIds existed: without a remembered sign-in they were saved as a guest.
      migrate: (stored) => {
        const state = (stored ?? {}) as { favItems?: FavItem[] };
        const favItems = (state.favItems ?? []).filter((i) => Number.isInteger(Number(i.id)));
        const signedIn = typeof localStorage !== "undefined" && localStorage.getItem("nf-user-hint") !== null;
        return { favItems, guestIds: signedIn ? [] : favItems.map((i) => Number(i.id)) } as unknown as FavState;
      },
      partialize: (state) => ({ favItems: state.favItems, guestIds: state.guestIds }) as unknown as FavState,
      // Hydrated after the first render (see UserInitializer) so the markup the browser
      // builds matches the server-rendered HTML instead of flashing a hydration mismatch.
      skipHydration: true,
    }
  )
);
