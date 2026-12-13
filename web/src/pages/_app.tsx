import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";
import "@/styles/globals.css";
import type { AppProps } from "next/app";
import { Notifications } from "@mantine/notifications";
import { AuthProvider } from "@/hooks/useAuth";
import {
  QueryClientProvider,
  QueryClient
} from "@tanstack/react-query";
import { Poppins } from "next/font/google";
import { RecoilRoot } from "recoil";
import { MantineProvider } from "@mantine/core";
import Head from "next/head";
import { useEffect, useState } from "react";
import { applyTheme } from "@/components/ThemeToggle";


const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"]
});

const queryClient = new QueryClient();

export default function App({ Component, pageProps }: AppProps) {
  const [colorScheme, setColorScheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    const saved = localStorage.getItem("theme");
    const initial: "light" | "dark" =
      saved === "dark" || saved === "light"
        ? saved
        : window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light";
    setColorScheme(initial);
    applyTheme(initial);

    const handleSync = (e: Event) => {
      const next = (e as CustomEvent<"light" | "dark">).detail;
      if (next === "light" || next === "dark") {
        setColorScheme(next);
      }
    };
    window.addEventListener("spedart-theme-change", handleSync);
    return () => window.removeEventListener("spedart-theme-change", handleSync);
  }, []);

  return (
    <>
      <Head>
        <link rel="icon" href="/logo.png" />
      </Head>
      <QueryClientProvider client={queryClient}>
        <MantineProvider forceColorScheme={colorScheme}>
          <Notifications />
          <RecoilRoot>
            <AuthProvider>
              <div className={`${poppins.className} min-h-screen bg-background text-foreground transition-colors duration-200`}>
                <Component {...pageProps} />
              </div>
            </AuthProvider>
          </RecoilRoot>
        </MantineProvider >
      </QueryClientProvider>
    </>
  )

}
