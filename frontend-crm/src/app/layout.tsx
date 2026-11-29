import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ThemeRegistry } from "@/theme/ThemeRegistry";
import { QueryProvider } from "@/context/QueryProvider";
import { AuthProvider } from "@/context/AuthContext";
import { CrmDataBootstrap } from "@/components/common/CrmDataBootstrap";
import { SessionExpiredGate } from "@/components/auth/SessionExpiredGate";
import { EnterTogglesCheckboxes } from "@/components/common/EnterTogglesCheckboxes";
import { DateInputGuard } from "@/components/common/DateInputGuard";
import { BackgroundImports } from "@/components/common/import/BackgroundImports";
import { APP_CONFIG } from "@/config/constants";
import InitColorSchemeScript from "@mui/material/InitColorSchemeScript";
import { COLOR_SCHEME_DEFAULT_MODE, COLOR_SCHEME_STORAGE_KEY } from "@/theme/colorScheme";

// The app font (theme.ts typography.fontFamily reads --font-inter). Self-hosted by next/font, variable weights.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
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
              {/* A session that ends while unsaved edits are on screen: sign in again without leaving the page.
                  The dialog itself loads on demand the first time it is needed. */}
              <SessionExpiredGate />
              {children}
              {/* Imports left running after their wizard closed: live progress, then the list refreshes (cards load on demand). */}
              <BackgroundImports />
            </AuthProvider>
          </QueryProvider>
        </ThemeRegistry>
      </body>
    </html>
  );
}
