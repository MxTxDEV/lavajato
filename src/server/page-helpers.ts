import "server-only";
import { notFound } from "next/navigation";
import { AppError } from "./errors";

/** Converte NOT_FOUND do serviço em 404 da página (inclusive acesso a dado de outra empresa). */
export async function orNotFound<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (err) {
    if (err instanceof AppError && err.code === "NOT_FOUND") notFound();
    throw err;
  }
}
