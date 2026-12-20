import type { Metadata } from "next";
import { StudioWorkspace } from "../../components/studio/StudioWorkspace";
import { SiteFooter, SiteHeader } from "../../components/ui/SiteHeader";

export const metadata: Metadata = { title: "สตูดิโอ · ตำบลไฟต์", description: "จัดแมตช์ กำกับ และส่งออกคลิปแนวตั้ง 1080×1920 จากศึกตัวตึงประจำตำบล" };

export default function StudioPage() {
  return (
    <main>
      <SiteHeader current="/studio" title="สตูดิโอ" />
      <StudioWorkspace />
      <SiteFooter />
    </main>
  );
}
