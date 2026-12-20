import type { JSX } from "@solidjs/web";
import DiagramWorkspace from "../../components/DiagramWorkspace";
import Reader from "../../components/Reader";

export default function DiagramMenu(): JSX.Element {
  return <DiagramWorkspace reader={<Reader />} />;
}
