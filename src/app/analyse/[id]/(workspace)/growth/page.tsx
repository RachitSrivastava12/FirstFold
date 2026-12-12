import { redirect } from "next/navigation";
export default async function Page({ params }: PageProps<"/analyse/[id]/growth">) { const { id } = await params; redirect(`/analyse/${id}/overview`); }
