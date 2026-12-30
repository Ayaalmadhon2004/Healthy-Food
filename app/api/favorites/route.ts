import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getServerMessages } from "@/lib/i18n";
import { formatFavorite, toRecipeId } from "@/lib/favorites";

export async function GET() {
  const m = await getServerMessages();
  try {
    // The user is always taken from the session, never from the query string.
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ favorites: [] }, { status: 200 });
    }
    const userId = sessionUser.id;

    const favorites = await prisma.favorite.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
    });

    const formatted = favorites.map(formatFavorite);

    return NextResponse.json({ favorites: formatted }, { status: 200 });

  } catch (error) {
    console.error("GET Error:", error);
    return NextResponse.json({ favorites: [], error: m.favoritesLoadFailed }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const m = await getServerMessages();
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ error: m.unauthorized }, { status: 401 });
    }
    const userId = sessionUser.id;

    // { recipeId, favorite } sets the state; without `favorite` the request toggles it.
    const body: { recipeId?: unknown; favorite?: unknown } | null = await request.json().catch(() => null);
    const rId = toRecipeId(body?.recipeId);

    if (rId === null) {
      return NextResponse.json({ error: m.invalidData }, { status: 400 });
    }

    // Only recipes that already exist in the database can be favorited;
    // clients can no longer create recipes through this endpoint.
    const recipe = await prisma.foodRecipe.findUnique({ where: { id: rId } });
    if (!recipe) {
      return NextResponse.json({ error: m.recipeNotFound }, { status: 404 });
    }

    const wanted =
      typeof body?.favorite === "boolean"
        ? body.favorite
        : !(await prisma.favorite.findUnique({ where: { userId_recipeId: { userId, recipeId: rId } } }));

    // deleteMany / skipDuplicates: two requests at the same moment must not collide.
    if (!wanted) {
      await prisma.favorite.deleteMany({ where: { userId, recipeId: rId } });
      return NextResponse.json({ message: "Removed" });
    }

    await prisma.favorite.createMany({
      skipDuplicates: true,
      data: [{
        userId,
        recipeId: rId,
        // Stored from the trusted DB record, not from client input.
        recipeData: {
          img: recipe.img,
          title: recipe.title,
          type: recipe.type,
          time: recipe.time,
          cal: recipe.cal,
          nutrition: recipe.nutrition,
          ingredients: recipe.ingredients,
          instructions: recipe.instructions,
        } as Prisma.InputJsonValue,
      }],
    });
    return NextResponse.json({ message: "Added" });

  } catch (error) {
    console.error("POST Error:", error);
    return NextResponse.json({ error: m.favoritesUpdateFailed }, { status: 500 });
  }
}