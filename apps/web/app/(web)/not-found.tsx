import Link from "next/link";

export default function MissingPage() {
  return (
    <main className="missing">
      <h1>Page unavailable</h1>
      <Link href="/">Back to Receipty</Link>
    </main>
  );
}
