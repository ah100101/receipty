import Link from "next/link";

export default function MissingPage() {
  return (
    <main>
      <h1>Page not found</h1>
      <Link href="/">Back to Receipty</Link>
    </main>
  );
}
