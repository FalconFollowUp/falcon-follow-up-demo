// Puts the chat page in its box. Used by the coach's workspace and the player app.
import { createRoot } from 'react-dom/client';
import { ChatPage, type ChatStore } from './ChatPage';

export function mountChatPage(box: Element, store: ChatStore): () => void {
  const root = createRoot(box);
  root.render(<ChatPage store={store} box={box} />);
  return () => root.unmount();
}
