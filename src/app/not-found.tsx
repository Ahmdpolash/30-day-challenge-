import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center space-y-3">
      <h1 className="font-serif text-2xl text-foreground">Page not found</h1>
      <Button asChild size="sm">
        <Link href="/">Back to Notebook</Link>
      </Button>
    </div>
  );
}
