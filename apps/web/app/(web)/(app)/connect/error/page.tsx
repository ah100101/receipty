import { Suspense } from "react";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { TextPlaceholder } from "@/components/household/placeholders";

export const metadata = { title: "Connection failed" };

type Route = PageProps<"/connect/error">;

const errorMessages: Record<string, string> = {
  access_denied: "Access was denied. Start again from your agent if you still want to connect.",
  invalid_client: "This agent could not be verified. Start again from your agent.",
  invalid_redirect: "This agent sent an invalid return address. Start again from your agent.",
  invalid_request: "This connection request is incomplete or has expired. Start again from your agent.",
  invalid_scope: "This agent asked for permissions Receipty does not grant. Start again from your agent.",
  unauthorized_client: "This agent is not allowed to connect this way. Start again from your agent.",
  unsupported_response_type: "This agent used an unsupported sign-in method. Start again from your agent.",
};

function descriptionFor(errorCode: string | undefined): string {
  if (!errorCode) return "This connection could not be completed. Start again from your agent.";
  return errorMessages[errorCode] ?? "This connection could not be completed. Start again from your agent.";
}

export default function Page({ searchParams }: Route) {
  return (
    <Workspace>
      <PageHeader title="Connection failed" />
      <Suspense
        fallback={
          <div className="content stack" inert>
            <p>
              <TextPlaceholder width="100%" />
              <TextPlaceholder width="45%" />
            </p>
          </div>
        }
      >
        <ErrorDetail searchParams={searchParams} />
      </Suspense>
    </Workspace>
  );
}

async function ErrorDetail({ searchParams }: Pick<Route, "searchParams">) {
  const params = await searchParams;
  const rawError = Array.isArray(params.error) ? params.error[0] : params.error;
  return (
    <div className="content stack">
      <p>{descriptionFor(rawError)}</p>
    </div>
  );
}
