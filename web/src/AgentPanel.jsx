import { ChatShell } from "./components/chat/chat-shell"
import "./ui/agent-panel.css"

export function AgentPanel({ sceneReady, onOpenSettings }) {
  return <ChatShell sceneReady={sceneReady} onOpenSettings={onOpenSettings} />
}
