import { redirect } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { PasskeySignIn } from "@/components/household/household-controls";
import { SitePage, projectRepositoryUrl } from "@/components/household/site-frame";
import { safeNextPath, signInDestination } from "@/lib/household/session";
import styles from "./sign-in.module.css";

// Someone already signed in goes on to their printers, before anything streams, as the homepage does.
// See: https://nextjs.org/docs/app/api-reference/file-conventions/route-segment-config/instant
export const instant = false;

export const metadata = {
  title: "Sign in",
  description: "Sign in with your passkey. Joining Receipty is by invitation only.",
};

export default async function SignIn({ searchParams }: PageProps<"/sign-in">) {
  const nextPath = safeNextPath((await searchParams).next);
  const destination = await signInDestination(nextPath);
  if (destination !== "/") redirect(destination);

  return (
    <SitePage current="sign-in">
      <main id="main" tabIndex={-1} className={styles.signIn}>
        <section className={styles.passkey} aria-labelledby="sign-in-title">
          <h1 id="sign-in-title">Sign in</h1>
          <p>Use the passkey you made when you joined. Your phone or computer will ask for it.</p>
          <PasskeySignIn nextPath={nextPath} />
        </section>
        <section className={styles.join} aria-labelledby="join-title">
          <h2 id="join-title">New here?</h2>
          <p>Joining this Receipty is by invitation only. You can join with:</p>
          <ul>
            <li>an invite receipt or link from someone already here, or</li>
            <li>the claim receipt your new printer prints.</li>
          </ul>
          <p className={styles.own}>
            Want your own?{" "}
            <a href={projectRepositoryUrl} target="_blank" rel="noopener noreferrer">
              Host your own Receipty <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </p>
        </section>
      </main>
    </SitePage>
  );
}
