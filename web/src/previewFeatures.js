import React from "react"
// Full browser preview only. The installed workbench excludes this import graph.
import "./ui/agent-panel.css"
import "./ui/agent-settings.css"
export { AgentPanel } from "./AgentPanel"
export { HarnessSettings } from "./HarnessSettings"
export { HarnessSyncCard } from "./HarnessSyncCard"
export { HarnessErrorBoundary } from "./HarnessErrorBoundary"
export { default as PracticeToolbarPreview } from "./PracticeToolbarPreview"
export const debugBuild = true
export const FsrsReview = React.lazy(() => import("./FsrsReview"))
export const FsrsSettings = React.lazy(() => import("./FsrsReview").then(module => ({ default: module.FsrsSettings })))
