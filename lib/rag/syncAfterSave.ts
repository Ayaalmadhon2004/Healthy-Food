import { after } from "next/server";
import { syncKitchen } from "@/lib/rag/sync";

async function syncQuietly(id: number): Promise<void> {
  try {
    await syncKitchen(id);
  } catch (error) {
    // The nightly job repairs whatever was missed here.
    console.error("knowledge sync: kitchen", id, "failed:", error instanceof Error ? error.name : typeof error);
  }
}

/** Refresh a kitchen's chunks once the response has been sent, so the save is neither delayed nor failed by it. */
export function syncKitchenAfterSave(id: number): void {
  try {
    after(() => syncQuietly(id));
  } catch {
    // Outside a request (a script) there is no response to wait for.
    void syncQuietly(id);
  }
}
