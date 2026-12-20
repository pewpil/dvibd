import type { JSX } from "@solidjs/web";
import { useParams } from "@solidjs/router";
import { defineFileRoute } from "@solidjs/router/fs";
import { httpStatus } from "@solidjs/web";
import DiagramReader from "../../../components/DiagramReader";
import DiagramWorkspace from "../../../components/DiagramWorkspace";
import { DIAGRAMS, type DiagramEntry } from "../../../data/diagrams";

/**
 * The reader preload can answer the unknown-slug case from the static catalog
 * alone, so the route returns a real 404 status without touching the server
 * source reader.
 */
export const route = defineFileRoute("/d/:slug", {
  preload: ({ params }) => {
    const entry: DiagramEntry | undefined = DIAGRAMS.find(
      (diagram: DiagramEntry): boolean => diagram.slug === params.slug,
    );
    if (entry === undefined) {
      return httpStatus(404);
    }
    return undefined;
  },
});

export default function ReaderRoute(): JSX.Element {
  const params = useParams<{ slug: string }>();
  return (
    <DiagramWorkspace
      selectedSlug={params.slug}
      reader={<DiagramReader slug={params.slug} />}
    />
  );
}
