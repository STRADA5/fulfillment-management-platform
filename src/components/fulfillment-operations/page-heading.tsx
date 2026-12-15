import { WorkspaceText } from "@/components/localization/workspace-language";
// Adapted unchanged from Shane phase7 components/ui/page-heading.tsx.
export function PageHeading({ title, description, }: {
    title: string;
    description: string;
}) {
    return (<header>
      <h1 className="text-3xl font-semibold tracking-tight text-slate-950">
        {<WorkspaceText text={title}/>}
      </h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
        {<WorkspaceText text={description}/>}
      </p>
    </header>);
}
