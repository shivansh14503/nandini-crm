import type { Metadata } from "next";
import { Suspense } from "react";
import localFont from "next/font/local";
import "./globals.css";
import { ThemeRegistry } from "@/theme/ThemeRegistry";
import { QueryProvider } from "@/context/QueryProvider";
import { AuthProvider } from "@/context/AuthContext";
import { CrmDataBootstrap } from "@/components/common/CrmDataBootstrap";
import { SessionExpiredGate } from "@/components/auth/SessionExpiredGate";
import { ImpersonationBanner } from "@/components/layout/ImpersonationBanner";
import { EnterTogglesCheckboxes } from "@/components/common/EnterTogglesCheckboxes";
import { DateInputGuard } from "@/components/common/DateInputGuard";
import { NumberInputWheelGuard } from "@/components/common/NumberInputWheelGuard";
import { TabSelectsDropdownOption } from "@/components/common/TabSelectsDropdownOption";
import { PreventFileDropNavigation } from "@/components/common/PreventFileDropNavigation";
import { BackgroundImports } from "@/components/common/import/BackgroundImports";
import { AdminRecentPagesTracker } from "@/components/settings/admin-home/AdminRecentPagesTracker";
import { SavedRecordApproval } from "@/components/approvals/SavedRecordApproval";
import { RecordPageSaveFlash } from "@/components/common/RecordPageSaveFlash";
import { LocationTracker } from "@/components/pulse/location/tracker/LocationTracker";
import { PulseTracker } from "@/components/pulse/tracker/PulseTracker";
import { AppFreshness } from "@/components/common/AppFreshness";
import { CodeLoadNotice } from "@/components/common/CodeLoadNotice";
import { APP_CONFIG } from "@/config/constants";
import InitColorSchemeScript from "@mui/material/InitColorSchemeScript";
import { COLOR_SCHEME_DEFAULT_MODE, COLOR_SCHEME_STORAGE_KEY } from "@/theme/colorScheme";

// The app font (theme.ts typography.fontFamily reads --font-inter): Inter, variable weights 100–900, latin, kept in
// the repo (app/fonts, SIL OFL) so a build never downloads it. next/font/google fetched it from Google Fonts on every
// cold build, and a failed download broke the dev build ("Can't resolve '@vercel/turbopack-next/internal/font/google/font'").
const inter = localFont({
  src: "./fonts/InterVariable-latin.woff2",
  weight: "100 900",
  style: "normal",
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: APP_CONFIG.appName,
  description: `Official CRM portal for ${APP_CONFIG.companyName}`,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${inter.variable} h-full antialiased`}
      // globals.css sets `scroll-behavior: smooth` on <html>; this tells Next.js to switch it off while it scrolls
      // to the top on a route change, so navigating never animates a long scroll.
      data-scroll-behavior="smooth"
      // InitColorSchemeScript adds the `.light` / `.dark` class before React hydrates.
      suppressHydrationWarning
    >
      <body className="min-h-full m-0">
        <InitColorSchemeScript
          attribute="class"
          defaultMode={COLOR_SCHEME_DEFAULT_MODE}
          modeStorageKey={COLOR_SCHEME_STORAGE_KEY}
        />
        <ThemeRegistry>
          <QueryProvider>
            <AuthProvider>
              <CrmDataBootstrap />
              <EnterTogglesCheckboxes />
              <DateInputGuard />
              <NumberInputWheelGuard />
              <TabSelectsDropdownOption />
              <PreventFileDropNavigation />
              {/* Reads usePathname(): with cacheComponents a URL hook outside <Suspense> blocks prerendering of every
                  route ("blocking-prerender-client-hook"). They render nothing until needed, so they stream in with no fallback. */}
              <Suspense fallback={null}>
                <AdminRecentPagesTracker />
                <RecordPageSaveFlash />
                <SavedRecordApproval />
                <PulseTracker />
                <LocationTracker />
              </Suspense>
              {/* A session that ends while unsaved edits are on screen: sign in again without leaving the page.
                  The dialog itself loads on demand the first time it is needed. */}
              <SessionExpiredGate />
              {/* The page's main landmark (screen readers, Lighthouse). `display: contents` keeps it out of the layout,
                  so every page lays itself out exactly as before; pages must not add a second <main>. */}
              <main id="main-content" className="contents">
                {children}
              </main>
              {/* "Sign in as" (SEC-11c): who the admin is signed in as, with "Return to your account". Renders nothing
                  otherwise; after <main>, so its spacer lets the end of the page scroll out from under it. */}
              <ImpersonationBanner />
              {/* After a deploy: "Update available · Refresh"; and Form Builder / settings saves reach open tabs (CRM-554). */}
              <AppFreshness />
              {/* A drawer or dialog whose code is fetched when first opened couldn't be fetched (CRM-760). */}
              <CodeLoadNotice />
              {/* Imports left running after their wizard closed: live progress, then the list refreshes (cards load on demand). */}
              <BackgroundImports />
            </AuthProvider>
          </QueryProvider>
        </ThemeRegistry>
      </body>
    </html>
  );
}
