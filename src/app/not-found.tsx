import { ClubPages } from "@/components/club-pages";

/**
 * The host serves this page for every address without a file, which includes
 * every club except Mauve FC. New clubs therefore need no publish.
 */
export default function NotFound() {
  return <ClubPages />;
}
