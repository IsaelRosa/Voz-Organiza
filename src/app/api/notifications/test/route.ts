import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { sendTestNotification } from "@/lib/notifications";

export async function POST() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  try {
    const result = await sendTestNotification(user.id);
    return NextResponse.json(result);
  } catch (err) {
    console.error("Test notification error:", err);
    return NextResponse.json(
      { error: "Erro ao enviar notificação de teste." },
      { status: 500 }
    );
  }
}
