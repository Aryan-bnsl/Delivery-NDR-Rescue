import { AsyncLocalStorage } from "node:async_hooks";
export type Role = "admin" | "operations" | "viewer";
export type Actor = { id: string; tenant: string; apiKey: string; role: Role };
const actors = new AsyncLocalStorage<Actor>();
export const actor = () => actors.getStore();
export const asActor = <T>(a: Actor, fn: () => Promise<T>) => actors.run(a, fn);
