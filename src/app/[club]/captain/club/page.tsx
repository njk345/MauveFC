import { CaptainAccess } from "@/components/auth/captain-access";
import { ClubSettings } from "@/components/club-settings";
export const metadata = { title: "Club settings" };
export default function Page() {
  return (
    <CaptainAccess>
      <ClubSettings />
    </CaptainAccess>
  );
}
