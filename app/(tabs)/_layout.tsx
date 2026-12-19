import { Tabs, router } from "expo-router";
import {
  ArrowLeftRight,
  CodeXml,
  Gamepad2,
  Move3d,
  Router,
} from "lucide-react-native";
import { useEffect } from "react";
import { BackHandler, Platform } from "react-native";
import * as ScreenOrientation from "expo-screen-orientation";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useIsWide } from "@/src/components/ui/responsive";
import { colors } from "@/src/components/ui/kit";
import { NavRail } from "@/src/components/ui/NavRail";
import { AppAlertHost } from "@/src/components/ui/AppAlert";
import { FaultRecoveryOverlay } from "@/src/components/ui/FaultRecoveryOverlay";
import { EstopBannerFrame } from "@/src/components/ui/safety/EstopBanner";
import { PromptDialog } from "@/src/components/ui/program/PromptDialog";
import { MockKeyboard } from "@/src/components/dev/MockKeyboard";
import { ProviderAutoStart } from "@/src/components/provider/ProviderAutoStart";
import { RobotProvider } from "@/src/providers/RobotProvider";
import { ActionSheetProvider } from "@expo/react-native-action-sheet";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";

export default function Layout() {
  // The app follows the phone's rotation. app.json allows it for new builds; unlocking here also
  // frees builds made while the manifest still pinned portrait.
  useEffect(() => {
    if (Platform.OS === "web") return;
    ScreenOrientation.unlockAsync().catch(() => {});
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ActionSheetProvider>
        <SafeAreaProvider>
          <RobotProvider>
            <StatusBar style="dark" />
            <ProviderAutoStart />
            {/* Hardwired e-stop: a red banner above every screen while active or latched. */}
            <EstopBannerFrame>
              <TabLayout />
            </EstopBannerFrame>
            <AppAlertHost />
            <FaultRecoveryOverlay />
            {/* A running program's operator prompt, answerable from any screen. */}
            <PromptDialog />
            {/* Web-only fake keyboard for the Playwright keyboard audit; renders nothing unless enabled. */}
            <MockKeyboard />
          </RobotProvider>
        </SafeAreaProvider>
      </ActionSheetProvider>
    </GestureHandlerRootView>
  );
}

// Block the Android hardware back button / swipe-to-exit at the navigation root.
// When there is nothing left to go back to, swallow the event instead of closing the app.
function usePreventBackExit() {
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!router.canGoBack()) {
        return true; // swallow — stay in the app
      }
      return false; // let Expo Router handle it normally
    });
    return () => sub.remove();
  }, []);
}

// A tab whose stack is currently showing one of these should NOT be reset to its index on a tab
// press — the user is mid-edit (a program / CNC / vision editor) or stepping through a teach wizard,
// and jumping to the index would throw that away. Matches "editing a program or inside a wizard".
function isProtectedRoute(name: string): boolean {
  return /builder|teach/i.test(name) || name === "vision-editor";
}

/** The name of the screen a tab's nested stack is currently showing (its index when never visited). */
function tabTopRoute(navigation: any, tabName: string): string {
  const nested = navigation.getState?.()?.routes?.find((r: any) => r.name === tabName)?.state;
  if (!nested?.routes?.length) return "index";
  const idx = typeof nested.index === "number" ? nested.index : nested.routes.length - 1;
  return nested.routes[idx]?.name ?? "index";
}

// Tapping a tab always lands on that tab's main index page — resetting any deeper stack — EXCEPT
// when the tab holds a program/vision/CNC editor or a step-by-step teach wizard, which is preserved
// so the tab tap doesn't discard in-progress work. Applies to both the bottom bar and the NavRail
// (both emit tabPress before navigating).
const tabResetListeners = ({ navigation, route }: any) => ({
  tabPress: (e: any) => {
    e.preventDefault();
    if (isProtectedRoute(tabTopRoute(navigation, route.name))) {
      navigation.navigate(route.name); // switch to / stay on the tab, keeping its editor or wizard
    } else {
      navigation.navigate(route.name, { screen: "index" }); // pop back to the tab's main page
    }
  },
});

export function TabLayout() {
  const insets = useSafeAreaInsets();
  const isWide = useIsWide();
  usePreventBackExit();
  // The rail owns the left inset; the right one (a landscape phone's cutout or navigation bar when
  // turned the other way) pads the page itself so content never runs under it.
  const sceneStyle = { paddingRight: insets.right, ...(isWide ? {} : { paddingLeft: insets.left }), backgroundColor: colors.background };

  return (
    <Tabs
      // Wide screens (tablet/desktop/web): custom branded navigation rail down
      // the left edge (see NavRail). Narrow screens keep the stock bottom bar.
      {...(isWide ? { tabBar: (props: any) => <NavRail {...props} /> } : {})}
      screenOptions={({ route }) => ({
        // Navigation chrome is owned by each page's <PageHeader> (breadcrumbs on
        // wide, named back affordance + connection status on narrow) — the stock
        // navigator header is disabled app-wide.
        headerShown: false,
        sceneStyle,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarPosition: isWide ? "left" : "bottom",
        // Wide renders the custom NavRail as the tab bar (above): it styles itself and
        // owns its own safe-area insets, so the built-in-bar options below don't apply.
        // Setting tabBarVariant:"material" here routed Android through the Material bar's
        // layout path and rendered the rail unstyled — so these stay narrow-only.
        ...(isWide ? {} : {
          tabBarVariant: "uikit" as const,
          tabBarStyle: { height: 60 + insets.bottom, paddingBottom: insets.bottom },
          tabBarLabelStyle: { fontSize: 12 },
        }),
        tabBarIcon: ({ color, size }) => {
          const icons: Record<string, any> = {
            robot: Router,
            program: CodeXml,
            control: Gamepad2,
            io: ArrowLeftRight,
            space: Move3d,
          };
          const IconComponent = icons[route.name] ?? Router;
          return <IconComponent size={size} color={color} />;
        },
      })}
    >
      <Tabs.Screen name="robot"   options={{ title: "Robot" }}   listeners={tabResetListeners} />
      <Tabs.Screen name="program" options={{ title: "Program" }} listeners={tabResetListeners} />
      <Tabs.Screen name="control" options={{ title: "Control" }} listeners={tabResetListeners} />
      <Tabs.Screen name="io"      options={{ title: "I/O" }}     listeners={tabResetListeners} />
      <Tabs.Screen name="space"   options={{ title: "Space" }}   listeners={tabResetListeners} />
    </Tabs>
  );
}
