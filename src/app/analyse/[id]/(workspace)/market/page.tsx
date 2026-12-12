import { redirect } from "next/navigation";
export default async function Page({ params }: PageProps<"/analyse/[id]/market">) { const { id } = await params; redirect(`/analyse/${id}/intelligence`); }
