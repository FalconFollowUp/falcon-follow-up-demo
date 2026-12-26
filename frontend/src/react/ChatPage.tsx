// Team chat: conversations on the left, messages on the right; on phones, one at a time.
// The data and the actions live in ../chat-ui.js; this file only shows them.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { DEMO } from '../demo-mode.js';
import { PICKER_LABEL, filterChats, filterPeople, initials, pickerAction, shortTime } from '../chat-ui.js';

interface Member { id: number; name: string; role: string }
interface Attachment { kind: 'film' | 'strategy'; id: string; title?: string }
interface Message { id: number; at: string; text: string | null; mine?: boolean; deleted?: boolean; system?: boolean; author: { name: string }; attachment?: Attachment | null }
interface Chat {
  id: number; kind: 'direct' | 'group'; title: string; members: Member[]; owner?: boolean; can_add?: boolean; can_remove?: boolean;
  unread?: number; last?: { text: string; at: string; mine?: boolean } | null; call?: { kind: string; participants: number[] } | null;
}
interface Person { id: number | null; player_id?: string; name: string; role: string; detail?: string; blocked?: boolean; has_account: boolean; can_invite?: boolean; invite_code?: string | null }
type Picker = 'new' | 'add' | null;
interface State { chats: Chat[]; people: Person[]; current: Chat | null; messages: Message[]; picker: Picker }
interface Actions {
  open(id: number): Promise<void>; back(): void; openPicker(kind: 'new' | 'add'): Promise<boolean>; closePicker(): void;
  pick(ids: number[], groupName: string): Promise<boolean>; invite(playerId: string): Promise<boolean>;
  send(text: string, attachment?: { kind: string; id: string }): Promise<boolean>; shareable(): Promise<Attachment[]>;
  deleteMessage(id: number): Promise<boolean>; report(id: number, reason: string): Promise<boolean>; rename(name: string): Promise<boolean>;
  remove(userId: number): Promise<boolean>; leave(): Promise<boolean>; block(userId: number, on: boolean): Promise<boolean>;
  startCall(kind: 'voice' | 'video'): void; joinCall(): void; openAttachment(a: Attachment): void;
}
export interface ChatStore { me: { id: number }; actions: Actions; get(): State; subscribe(f: () => void): () => void; inCall(chatId: number): boolean }

export function ChatPage({ store, box }: { store: ChatStore; box?: Element }) {
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  const open = Boolean(state.current);
  useEffect(() => { box?.classList.toggle('thread-open', open); }, [box, open]);   // phones show the list or the messages
  return (
    <>
      <ChatSide state={state} actions={store.actions} />
      <section className="chat-thread" data-thread aria-live="polite">
        {state.current
          ? <Thread key={state.current.id} chat={state.current} state={state} store={store} />
          : <div className="chat-empty">Choose a conversation, or start a new one.</div>}
      </section>
    </>
  );
}

function ChatSide({ state, actions }: { state: State; actions: Actions }) {
  const [query, setQuery] = useState('');
  const { chats, current, picker } = state;
  const rows: Chat[] = filterChats(chats, query);
  return (
    <aside className="chat-side">
      <div className="chat-side-head">
        <input type="search" placeholder="Search chats" aria-label="Search chats" data-chat-search value={query} onChange={e => setQuery(e.target.value)} />
        <button type="button" className="chat-new" data-new="new" onClick={() => actions.openPicker('new')}>＋ New chat / Add people</button>
      </div>
      {picker && <PeoplePicker key={picker} mode={picker} people={state.people} chat={current} actions={actions} />}
      <ul className="chat-list" data-list aria-label="Conversations">
        {rows.map(c => (
          <li key={c.id}>
            <button type="button" className={`chat-row ${current?.id === c.id ? 'active' : ''}`} data-open={c.id} onClick={() => actions.open(c.id)}>
              <span className={`chat-avatar ${c.kind}`}>{c.kind === 'group' ? '👥' : initials(c.title)}</span>
              <span className="chat-row-main"><strong>{c.title}</strong><small>{c.last ? `${c.last.mine ? 'You: ' : ''}${c.last.text}` : 'No messages yet'}</small></span>
              <span className="chat-row-side"><small>{shortTime(c.last?.at)}</small>{c.unread ? <b className="chat-badge">{c.unread}</b> : null}</span>
            </button>
          </li>
        ))}
        {!rows.length && <li className="chat-none">{chats.length ? 'No chats match your search.' : 'No chats yet. Start one with "New chat".'}</li>}
      </ul>
      <p className="chat-privacy">🔒 Only members can read a chat. Messages are encrypted and never sent to AI.</p>
    </aside>
  );
}

/** One picker for "New chat" and "Add people": tick one person for a 1-on-1, or several for a group. */
function PeoplePicker({ mode, people, chat, actions }: { mode: 'new' | 'add'; people: Person[]; chat: Chat | null; actions: Actions }) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const [groupName, setGroupName] = useState('');
  const [busy, setBusy] = useState(false);
  const action = pickerAction(mode, picked.length) as keyof typeof PICKER_LABEL | null;
  const rows: Person[] = filterPeople(people, query);
  const adding = mode === 'add';
  async function go() { setBusy(true); await actions.pick(picked, groupName); setBusy(false); }
  return (
    <div className="chat-picker" data-picker>
      <div className="chat-picker-head">
        <strong>{adding ? `Add people to ${chat?.title}` : 'New chat'}</strong>
        <button type="button" className="msg-act" data-close-picker onClick={actions.closePicker}>Cancel</button>
      </div>
      <p className="chat-picker-help">{adding ? 'Only people on your team. They see new messages from now on.' : 'Pick one person for a 1-on-1, or several for a group. Only people on your team.'}</p>
      <input type="search" data-people-search placeholder="Search by name or role" aria-label="Search your team by name or role" autoComplete="off" autoFocus
        value={query} onChange={e => setQuery(e.target.value)} />
      {action === 'group' && <input data-group-name maxLength={60} placeholder="Group name, e.g. Wide Receivers" aria-label="Group name" value={groupName} onChange={e => setGroupName(e.target.value)} />}
      <ul data-people aria-label="People on your team">
        {rows.map(p => p.has_account && p.id !== null
          ? <PersonRow key={p.id} person={p} inGroup={adding && Boolean(chat?.members.some(m => m.id === p.id))} checked={picked.includes(p.id)}
              onToggle={on => setPicked(now => on ? [...now, p.id!] : now.filter(id => id !== p.id))} />
          : (
            <li key={p.player_id} className="chat-person-row no-account">
              <span className="chat-avatar pending">{initials(p.name)}</span>
              <span className="chat-person-text">{p.name}<small>{p.detail || 'Player'} · no account yet</small></span>
              {p.invite_code ? <span className="chat-invite-code" title={`Give this code to ${p.name}`}>Code {p.invite_code}</span>
                : p.can_invite && p.player_id ? <button type="button" className="chat-invite" data-invite={p.player_id} onClick={() => actions.invite(p.player_id!)}>Invite</button> : null}
            </li>
          ))}
        {!rows.length && <li className="chat-none">{people.length ? 'No one on your team matches.' : 'No one else is on your team yet.'}</li>}
      </ul>
      <div className="chat-picker-foot">
        <span data-picked-count>{picked.length ? `${picked.length} selected` : ''}</span>
        <button type="button" className="chat-send" data-picker-go disabled={!action || busy} onClick={go}>{action ? PICKER_LABEL[action] : adding ? 'Add to group' : 'Start chat'}</button>
      </div>
    </div>
  );
}

function PersonRow({ person: p, inGroup, checked, onToggle }: { person: Person; inGroup: boolean; checked: boolean; onToggle: (on: boolean) => void }) {
  return (
    <li className="chat-person-row">
      <label>
        <input type="checkbox" value={p.id!} data-member checked={checked} disabled={p.blocked || inGroup} onChange={e => onToggle(e.target.checked)} />
        <span className="chat-avatar">{initials(p.name)}</span>
        <span className="chat-person-text">{p.name}<small>{p.detail || (p.role === 'coach' ? 'Coach' : 'Player')}{p.blocked ? ' · blocked' : ''}{inGroup ? ' · in this group' : ''}</small></span>
      </label>
    </li>
  );
}

function Thread({ chat, state, store }: { chat: Chat; state: State; store: ChatStore }) {
  const { me, actions } = store;
  const other = chat.members.find(m => m.id !== me.id);
  const list = useRef<HTMLOListElement>(null);
  const last = state.messages[state.messages.length - 1]?.id;
  useLayoutEffect(() => { if (list.current) list.current.scrollTop = list.current.scrollHeight; }, [last]);   // only when a message arrives
  const who = chat.kind === 'group'
    ? `${chat.members.length} members · ${chat.members.map(m => (m.id === me.id ? 'You' : m.name)).join(', ')}`
    : other?.role === 'coach' ? 'Coach' : 'Player';
  const callToJoin = chat.call && !chat.call.participants.includes(me.id) && !store.inCall(chat.id);
  return (
    <>
      <header className="chat-head">
        <button type="button" className="chat-back" data-back aria-label="Back to chats" onClick={actions.back}>←</button>
        <div><h3>{chat.title}</h3><small>{who}</small></div>
        {!DEMO && <>
          <button type="button" className="chat-call" data-call-start="voice" aria-label="Voice call (experimental)" title="Voice call (experimental: works best on the same network)" onClick={() => actions.startCall('voice')}>📞</button>
          <button type="button" className="chat-call" data-call-start="video" aria-label="Video call (experimental)" title="Video call (experimental: works best on the same network)" onClick={() => actions.startCall('video')}>🎥</button>
        </>}
        <ChatMenu chat={chat} other={other} me={me} blocked={Boolean(state.people.find(p => p.id === other?.id)?.blocked)} actions={actions} />
      </header>
      {callToJoin && <div className="chat-call-bar"><span>{chat.call!.kind === 'video' ? '🎥' : '📞'} Call in progress</span><button type="button" data-call-join onClick={actions.joinCall}>Join</button></div>}
      <ol className="chat-messages" data-messages ref={list}>
        {state.messages.map(m => <Bubble key={m.id} message={m} inGroup={chat.kind === 'group'} actions={actions} />)}
        {!state.messages.length && <li className="chat-none">No messages yet. Say hello 👋</li>}
      </ol>
      <Compose title={chat.title} actions={actions} />
    </>
  );
}

function ChatMenu({ chat, other, me, blocked, actions }: { chat: Chat; other?: Member; me: { id: number }; blocked: boolean; actions: Actions }) {
  const menu = useRef<HTMLDetailsElement>(null);
  function rename() { const name = window.prompt('New group name', chat.title); if (name) void actions.rename(name); }
  function block() {
    if (blocked || window.confirm('Block this person? Neither of you can send 1-on-1 messages until you unblock.')) void actions.block(other!.id, !blocked);
  }
  return (
    <details className="chat-menu" ref={menu}>
      <summary aria-label="Chat options">⋯</summary>
      <div onClick={() => { if (menu.current) menu.current.open = false; }}>
        {chat.kind === 'group' && chat.owner && <button type="button" data-rename onClick={rename}>Rename group</button>}
        {chat.can_add && <button type="button" data-add onClick={() => actions.openPicker('add')}>Add people</button>}
        {chat.can_remove && chat.members.filter(m => m.id !== me.id).map(m => (
          <button key={m.id} type="button" data-remove={m.id} onClick={() => { if (window.confirm('Remove this person from the group?')) void actions.remove(m.id); }}>Remove {m.name}</button>
        ))}
        {chat.kind === 'group'
          ? <button type="button" data-leave onClick={() => { if (window.confirm('Leave this group? You will stop seeing its messages.')) void actions.leave(); }}>Leave group</button>
          : other && <button type="button" data-block={other.id} onClick={block}>{blocked ? 'Unblock' : 'Block'} {other.name}</button>}
      </div>
    </details>
  );
}

function Bubble({ message: m, inGroup, actions }: { message: Message; inGroup: boolean; actions: Actions }) {
  if (m.system) return <li className="msg-system" data-msg={m.id}><span>{/missed|declined|cancelled/i.test(m.text || '') ? '📵' : '📞'} {m.text} · {shortTime(m.at)}</span></li>;
  function report() { const reason = window.prompt('Report this message to the coaches. What is wrong? (optional)'); if (reason !== null) void actions.report(m.id, reason); }
  return (
    <li className={`msg ${m.mine ? 'mine' : ''} ${m.deleted ? 'deleted' : ''}`} data-msg={m.id}>
      {inGroup && !m.mine && <span className="msg-author">{m.author.name}</span>}
      <div className="msg-body">
        {m.deleted ? <em>Message deleted</em> : <>
          {m.text && <p style={{ whiteSpace: 'pre-line' }}>{m.text}</p>}
          {m.attachment && (
            <button type="button" className="chat-card" data-attachment onClick={() => actions.openAttachment(m.attachment!)}>
              <span>{m.attachment.kind === 'film' ? '🎬 Film' : '🏈 Strategy board'}</span><strong>{m.attachment.title}</strong>
            </button>
          )}
        </>}
      </div>
      <span className="msg-meta">
        {shortTime(m.at)}
        {!m.deleted && <> · {m.mine
          ? <button type="button" className="msg-act" data-delete={m.id} onClick={() => { if (window.confirm('Delete this message for everyone?')) void actions.deleteMessage(m.id); }}>Delete</button>
          : <button type="button" className="msg-act" data-report={m.id} onClick={report}>Report</button>}</>}
      </span>
    </li>
  );
}

/** The message box keeps what you are typing when new messages arrive, and when a message could not be sent. */
function Compose({ title, actions }: { title: string; actions: Actions }) {
  const [text, setText] = useState('');
  const [items, setItems] = useState<Attachment[] | null>(null);
  const sending = useRef(false), input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  async function send(attachment?: Attachment) {
    if (sending.current) return;   // Enter pressed twice sends once
    sending.current = true;
    const draft = text;
    try { if (await actions.send(draft, attachment && { kind: attachment.kind, id: attachment.id })) setText(now => (now === draft ? '' : now)); }
    finally { sending.current = false; }
  }
  return (
    <form className="chat-compose" data-compose onSubmit={e => { e.preventDefault(); void send(); }}>
      {items && (
        <div className="chat-share" data-share>
          {items.map(i => <button key={`${i.kind}-${i.id}`} type="button" data-pick onClick={() => { setItems(null); void send(i); }}>{i.kind === 'film' ? '🎬' : '🏈'} {i.title}</button>)}
          {!items.length && <p>Nothing you can share yet.</p>}
        </div>
      )}
      <button type="button" className="chat-attach" data-attach aria-label="Share film or a strategy board" aria-expanded={Boolean(items)}
        onClick={async () => setItems(items ? null : await actions.shareable())}>＋</button>
      <label className="sr-only" htmlFor="chat-text">Message</label>
      <textarea id="chat-text" ref={input} rows={1} maxLength={2000} placeholder={`Message ${title}`} value={text} onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
      <button type="submit" className="chat-send">Send</button>
    </form>
  );
}
