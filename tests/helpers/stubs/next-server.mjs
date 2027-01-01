// after() only queues, as in Next where the task runs once the response is sent; tests run the queue with runAfterTasks().
globalThis.__afterTasks ??= [];
export function after(task) {
  globalThis.__afterTasks.push(task);
}
// Route handlers use the real response classes.
export { NextRequest, NextResponse } from "next/server.js";
