"use server";
import { runAction, str } from "@/server/action";
import { submitPublicBooking } from "@/server/services/public-booking";
export async function submitRequestAction(slug: string, date: string, serviceId: string, _p: unknown, fd: FormData) {
  return runAction(()=>submitPublicBooking(slug,{date,serviceId,time:str(fd,"time"),name:str(fd,"name"),phone:str(fd,"phone")}),"Solicitação recebida. Aguarde a confirmação do lava-jato.");
}
