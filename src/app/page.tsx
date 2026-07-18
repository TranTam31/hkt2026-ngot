import { redirect } from "next/navigation";

// Sản phẩm xoay quanh agent chatbot: vào app là vào thẳng giao diện chat.
export default function Home() {
  redirect("/ask");
}
