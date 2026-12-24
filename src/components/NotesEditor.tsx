'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import {
  EditorContent,
  Extension,
  Mark,
  mergeAttributes,
  useEditor,
  useEditorState,
  type Editor,
  type JSONContent,
  type Range,
} from '@tiptap/react';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion, { exitSuggestion, type SuggestionProps } from '@tiptap/suggestion';
import StarterKit from '@tiptap/starter-kit';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { Player } from '@/types';
import { hasNotes } from '@/utils/notes';
import { useToast } from './Toast';
import Icon, { IconName } from './NotesEditorIcons';
import styles from './NotesEditor.module.css';

const playerHref = (kingdomId: string | number, playerId: string) => `/${kingdomId}/players/${playerId}`;

/**
 * A link to a player's profile: like a link, but the target is picked from the players
 * (saved as <a data-player-id data-kingdom-id href="/{kingdom}/players/{playerId}">)
 */
const PlayerLink = Mark.create({
  name: 'playerLink',
  // Parsed before the regular link, so the player's anchors stay player links
  priority: 1001,
  inclusive: false,
  excludes: 'link',

  addAttributes() {
    return {
      playerId: { default: null, parseHTML: (el) => el.getAttribute('data-player-id') },
      kingdomId: { default: null, parseHTML: (el) => el.getAttribute('data-kingdom-id') },
    };
  },

  parseHTML() {
    return [{ tag: 'a[data-player-id]' }];
  },

  renderHTML({ mark, HTMLAttributes }) {
    const { playerId, kingdomId } = mark.attrs;
    return [
      'a',
      mergeAttributes(
        {
          href: playerHref(kingdomId, playerId),
          'data-player-id': playerId,
          'data-kingdom-id': kingdomId,
          class: 'player-link',
          title: 'Open the player profile',
        },
        // The attributes are rendered above under their data-* names
        Object.fromEntries(Object.entries(HTMLAttributes).filter(([key]) => key !== 'playerId' && key !== 'kingdomId'))
      ),
      0,
    ];
  },
});

const MAX_PLAYER_RESULTS = 8;

/** The players whose name or alias contains the query, by name (each player once) */
const matchPlayers = (players: Player[], query: string) => {
  const q = query.trim().toLowerCase();
  const unique = Array.from(new Map(players.map((p) => [String(p.id), p])).values());
  return unique
    .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.aliasName ?? '').toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, MAX_PLAYER_RESULTS);
};

const playerLinkAttrs = (player: Player) => ({ playerId: player.playerId, kingdomId: String(player.kingdomId) });

/** Inserts the player's name as a link to the profile (replacing the range, e.g. the typed "@que") */
const insertPlayer = (editor: Editor, player: Player, range?: Range) => {
  const content = [
    { type: 'text', text: player.name, marks: [{ type: 'playerLink', attrs: playerLinkAttrs(player) }] },
    { type: 'text', text: ' ' },
  ];
  const chain = editor.chain().focus();
  (range ? chain.insertContentAt(range, content) : chain.insertContent(content)).run();
};

const mentionKey = new PluginKey('playerMention');

/** The "@" list of players while typing */
interface MentionState {
  items: Player[];
  query: string;
  index: number;
  rect: DOMRect | null;
  command: (player: Player) => void;
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Notes saved before the editor are plain text: each line becomes a paragraph */
const toEditorContent = (value: string) =>
  !value.trim() || /^\s*</.test(value)
    ? value
    : value
        .split('\n')
        .map((line) => `<p>${escapeHtml(line)}</p>`)
        .join('');

const HEADING_OPTIONS = [
  { value: '0', label: 'Paragraph' },
  ...[1, 2, 3, 4, 5, 6].map((level) => ({ value: String(level), label: `Heading ${level}` })),
];

type Level = 1 | 2 | 3 | 4 | 5 | 6;

interface NotesEditorProps {
  id?: string;
  /** The saved notes (HTML, or plain text from before the editor) */
  initialValue: string;
  /** Called with the HTML ('' when empty) */
  onChange: (value: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  /** Players that the Player button can link to */
  players: Player[];
}

/** Rich text notes of an event: headings, formatting, lists, links and links to players' profiles */
export default function NotesEditor({
  id,
  initialValue,
  onChange,
  readOnly = false,
  placeholder = 'Anything to remember about this event... (type @ to mention a player)',
  players,
}: NotesEditorProps) {
  const router = useRouter();
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const playersRef = useRef(players);
  useEffect(() => {
    playersRef.current = players;
  }, [players]);

  // "@": the list is React state, the suggestion plugin reads it through the ref (key handling)
  const [mention, setMentionState] = useState<MentionState | null>(null);
  const mentionRef = useRef<MentionState | null>(null);
  const setMention = (next: MentionState | null) => {
    mentionRef.current = next;
    setMentionState(next);
  };

  // Created once: the plugin's callbacks only go through the refs (read on typing, never while rendering)
  // eslint-disable-next-line react-hooks/refs
  const [playerMention] = useState(() =>
    Extension.create({
      name: 'playerMention',
      addProseMirrorPlugins() {
        return [
          Suggestion<Player, Player>({
            editor: this.editor,
            pluginKey: mentionKey,
            char: '@',
            // Player names can have spaces
            allowSpaces: true,
            items: ({ query }) => matchPlayers(playersRef.current, query),
            command: ({ editor, range, props }) => insertPlayer(editor, props, range),
            render: () => {
              const show = (props: SuggestionProps<Player, Player>) =>
                setMention({
                  items: props.items,
                  query: props.query,
                  index: 0,
                  rect: props.clientRect?.() ?? null,
                  command: (player) => props.command(player),
                });
              return {
                onStart: show,
                onUpdate: show,
                onExit: () => setMention(null),
                onKeyDown: ({ event, view }) => {
                  const current = mentionRef.current;
                  if (!current || current.items.length === 0) return false;
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    const step = event.key === 'ArrowDown' ? 1 : -1;
                    const count = current.items.length;
                    setMention({ ...current, index: (current.index + step + count) % count });
                    return true;
                  }
                  if (event.key === 'Enter' || event.key === 'Tab') {
                    current.command(current.items[current.index]);
                    return true;
                  }
                  if (event.key === 'Escape') {
                    exitSuggestion(view, mentionKey);
                    return true;
                  }
                  return false;
                },
              };
            },
          }),
        ];
      },
    })
  );

  const editor = useEditor({
    immediatelyRender: false,
    editable: !readOnly,
    content: toEditorContent(initialValue),
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] },
        link: {
          openOnClick: true,
          autolink: true,
          defaultProtocol: 'https',
          HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer nofollow' },
        },
      }),
      PlayerLink,
      playerMention,
      Highlight,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder }),
    ],
    editorProps: {
      attributes: { class: styles.content, ...(id ? { id } : {}) },
      handleClick: (view, _pos, event) => {
        const anchor = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[data-player-id]');
        if (!anchor) return false;
        event.preventDefault();
        const href = anchor.getAttribute('href');
        if (!href) return true;
        // While editing, open the profile in a new tab so the unsaved changes stay
        if (view.editable || event.ctrlKey || event.metaKey) window.open(href, '_blank', 'noopener');
        else router.push(href);
        return true;
      },
    },
    onUpdate: ({ editor }) => onChangeRef.current(editor.isEmpty ? '' : editor.getHTML()),
  });

  useEffect(() => {
    editor?.setEditable(!readOnly);
  }, [editor, readOnly]);

  if (readOnly && (editor ? editor.isEmpty : !hasNotes(initialValue))) {
    return <p className={styles.empty}>No notes.</p>;
  }

  return (
    <div className={`${styles.editor} ${readOnly ? styles.readOnly : ''}`}>
      {editor &&
        (readOnly ? (
          <div className={`${styles.toolbar} ${styles.copyOnlyToolbar}`}>
            <CopyButtons editor={editor} />
          </div>
        ) : (
          <Toolbar editor={editor} players={players} />
        ))}
      <EditorContent editor={editor} />
      {!readOnly && mention && <MentionList mention={mention} onHover={(index) => setMention({ ...mention, index })} />}
    </div>
  );
}

/** The players matching what's typed after "@", under the caret */
function MentionList({ mention, onHover }: { mention: MentionState; onHover: (index: number) => void }) {
  const { items, query, index, rect } = mention;
  // Typing on after a name that matches nobody ("@Bob is coming"): no list in the way
  if (!rect || (items.length === 0 && query.includes(' '))) return null;

  return createPortal(
    <div className={`${styles.popup} ${styles.mentionPopup}`} style={{ top: rect.bottom + 6, left: rect.left }}>
      <ul className={styles.playerList} role="listbox">
        {items.length === 0 && <li className={styles.noPlayers}>No players found</li>}
        {items.map((player, i) => (
          <li key={player.id}>
            <button
              type="button"
              role="option"
              aria-selected={i === index}
              className={`${styles.playerOption} ${i === index ? styles.highlighted : ''}`}
              // Keep the editor focused
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => onHover(i)}
              onClick={() => mention.command(player)}
            >
              <span>{player.name}</span>
              {player.aliasName && player.aliasName !== player.name && (
                <span className={styles.playerAlias}>{player.aliasName}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>,
    document.body
  );
}

type Popup = 'link' | 'player' | null;

function Toolbar({ editor, players }: { editor: Editor; players: Player[] }) {
  const [popup, setPopup] = useState<Popup>(null);

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      heading: ([1, 2, 3, 4, 5, 6] as Level[]).find((level) => e.isActive('heading', { level })) ?? 0,
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      highlight: e.isActive('highlight'),
      code: e.isActive('code'),
      bulletList: e.isActive('bulletList'),
      orderedList: e.isActive('orderedList'),
      taskList: e.isActive('taskList'),
      blockquote: e.isActive('blockquote'),
      alignCenter: e.isActive({ textAlign: 'center' }),
      alignRight: e.isActive({ textAlign: 'right' }),
      link: e.isActive('link'),
      playerLink: e.isActive('playerLink'),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });

  const chain = () => editor.chain().focus();

  const button = (icon: IconName, title: string, active: boolean, run: () => void, disabled = false) => (
    <button
      type="button"
      className={`${styles.toolButton} ${active ? styles.active : ''}`}
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      // Keep the editor's selection while clicking the toolbar
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      <Icon name={icon} />
    </button>
  );

  return (
    <div className={styles.toolbar}>
      <select
        className={styles.headingSelect}
        value={String(state.heading)}
        aria-label="Text style"
        onChange={(e) => {
          const level = Number(e.target.value);
          if (level === 0) chain().setParagraph().run();
          else
            chain()
              .setHeading({ level: level as Level })
              .run();
        }}
      >
        {HEADING_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>

      <span className={styles.separator} />
      {button('bold', 'Bold (Ctrl+B)', state.bold, () => chain().toggleBold().run())}
      {button('italic', 'Italic (Ctrl+I)', state.italic, () => chain().toggleItalic().run())}
      {button('underline', 'Underline (Ctrl+U)', state.underline, () => chain().toggleUnderline().run())}
      {button('strike', 'Strikethrough', state.strike, () => chain().toggleStrike().run())}
      {button('highlight', 'Highlight', state.highlight, () => chain().toggleHighlight().run())}
      {button('code', 'Inline code', state.code, () => chain().toggleCode().run())}

      <span className={styles.separator} />
      {button('bulletList', 'Bullet list', state.bulletList, () => chain().toggleBulletList().run())}
      {button('orderedList', 'Numbered list', state.orderedList, () => chain().toggleOrderedList().run())}
      {button('taskList', 'Checklist', state.taskList, () => chain().toggleTaskList().run())}
      {button('quote', 'Quote', state.blockquote, () => chain().toggleBlockquote().run())}
      {button('divider', 'Divider', false, () => chain().setHorizontalRule().run())}

      <span className={styles.separator} />
      {button('alignLeft', 'Align left', !state.alignCenter && !state.alignRight, () =>
        chain().setTextAlign('left').run()
      )}
      {button('alignCenter', 'Align center', state.alignCenter, () => chain().setTextAlign('center').run())}
      {button('alignRight', 'Align right', state.alignRight, () => chain().setTextAlign('right').run())}

      <span className={styles.separator} />
      <div className={styles.popupAnchor}>
        {button('link', 'Link', state.link || popup === 'link', () => setPopup(popup === 'link' ? null : 'link'))}
        {popup === 'link' && <LinkPopup editor={editor} onClose={() => setPopup(null)} />}
      </div>
      <div className={styles.popupAnchor}>
        {button('player', 'Player', state.playerLink || popup === 'player', () =>
          setPopup(popup === 'player' ? null : 'player')
        )}
        {popup === 'player' && <PlayerPopup editor={editor} players={players} onClose={() => setPopup(null)} />}
      </div>

      <span className={styles.separator} />
      {button('clearFormat', 'Clear formatting', false, () => chain().unsetAllMarks().clearNodes().run())}
      {button('undo', 'Undo (Ctrl+Z)', false, () => chain().undo().run(), !state.canUndo)}
      {button('redo', 'Redo (Ctrl+Shift+Z)', false, () => chain().redo().run(), !state.canRedo)}

      <CopyButtons editor={editor} />
    </div>
  );
}

/** Plain text of the notes, keeping the structure readable: list markers, checkboxes, dividers */
const toPlainText = (doc: JSONContent): string => {
  const inline = (node: JSONContent): string =>
    node.type === 'text'
      ? (node.text ?? '')
      : node.type === 'hardBreak'
        ? '\n'
        : (node.content ?? []).map(inline).join('');

  const blocks = (nodes: JSONContent[] = [], indent = ''): string[] =>
    nodes.flatMap((node) => {
      switch (node.type) {
        case 'bulletList':
        case 'orderedList':
        case 'taskList': {
          const start = (node.attrs?.start as number | undefined) ?? 1;
          return (node.content ?? []).flatMap((item, i) => {
            const marker =
              node.type === 'orderedList'
                ? `${start + i}. `
                : node.type === 'taskList'
                  ? `[${item.attrs?.checked ? 'x' : ' '}] `
                  : '- ';
            const [first, ...rest] = blocks(item.content, indent + '   ');
            return [`${indent}${marker}${(first ?? '').trimStart()}`, ...rest];
          });
        }
        case 'blockquote':
          return blocks(node.content).map((line) => `${indent}> ${line}`);
        case 'horizontalRule':
          return [`${indent}---`];
        case 'codeBlock':
          return inline(node)
            .split('\n')
            .map((line) => indent + line);
        default:
          return [indent + inline(node)];
      }
    });

  return blocks(doc.content).join('\n').trim();
};

/** The notes' HTML for pasting elsewhere: player links (relative in the app) get the full address */
const toShareableHtml = (html: string) => html.replace(/href="\//g, `href="${window.location.origin}/`);

type CopyKind = 'formatted' | 'plain';

/** Copy the whole notes: with the formatting (HTML, with plain text as fallback) or as plain text */
function CopyButtons({ editor }: { editor: Editor }) {
  const toast = useToast();
  const [copied, setCopied] = useState<CopyKind | null>(null);
  const isEmpty = useEditorState({ editor, selector: ({ editor: e }) => e.isEmpty });

  const copy = async (kind: CopyKind) => {
    const text = toPlainText(editor.getJSON());
    try {
      if (kind === 'formatted' && typeof ClipboardItem !== 'undefined') {
        const html = toShareableHtml(editor.getHTML());
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([text], { type: 'text/plain' }),
          }),
        ]);
      } else {
        await navigator.clipboard.writeText(text);
      }
      setCopied(kind);
      setTimeout(() => setCopied((current) => (current === kind ? null : current)), 2000);
      toast.success(kind === 'formatted' ? 'Notes copied with formatting' : 'Notes copied as plain text');
    } catch (error) {
      console.error('Failed to copy the notes:', error);
      toast.error('Failed to copy to clipboard');
    }
  };

  const copyButton = (kind: CopyKind, icon: IconName, title: string) => (
    <button
      type="button"
      className={`${styles.toolButton} ${copied === kind ? styles.copied : ''}`}
      title={title}
      aria-label={title}
      disabled={isEmpty}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => copy(kind)}
    >
      <Icon name={copied === kind ? 'check' : icon} />
    </button>
  );

  return (
    <div className={styles.copyButtons}>
      {copyButton('formatted', 'copy', 'Copy all notes with formatting')}
      {copyButton('plain', 'copyText', 'Copy all notes as plain text')}
    </div>
  );
}

/** Closes the popup on Escape or a click outside of it */
function usePopupClose(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const onDown = (e: MouseEvent) => {
      // The toolbar button toggles the popup itself
      const anchor = ref.current?.parentElement;
      if (anchor && !anchor.contains(e.target as Node)) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [onClose]);
  return ref;
}

function LinkPopup({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const ref = usePopupClose(onClose);
  const [url, setUrl] = useState(() => (editor.getAttributes('link').href as string | undefined) ?? '');
  const [text, setText] = useState('');
  const hasSelection = !editor.state.selection.empty || editor.isActive('link');

  const apply = () => {
    const href = url.trim();
    if (!href) return;
    const chain = editor.chain().focus().extendMarkRange('link');
    if (hasSelection) chain.setLink({ href }).run();
    else {
      chain
        .insertContent({ type: 'text', text: text.trim() || href, marks: [{ type: 'link', attrs: { href } }] })
        .unsetMark('link')
        .insertContent(' ')
        .run();
    }
    onClose();
  };

  const remove = () => {
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
    onClose();
  };

  return (
    <div ref={ref} className={styles.popup}>
      <form
        className={styles.popupForm}
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <input
          className={styles.popupInput}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://..."
          autoFocus
        />
        {!hasSelection && (
          <input
            className={styles.popupInput}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Text (optional)"
          />
        )}
        <div className={styles.popupActions}>
          {editor.isActive('link') && (
            <button type="button" className={styles.popupButton} onClick={remove}>
              Remove
            </button>
          )}
          <button type="submit" className={`${styles.popupButton} ${styles.primary}`} disabled={!url.trim()}>
            {editor.isActive('link') ? 'Update' : 'Add link'}
          </button>
        </div>
      </form>
    </div>
  );
}

function PlayerPopup({ editor, players, onClose }: { editor: Editor; players: Player[]; onClose: () => void }) {
  const ref = usePopupClose(onClose);
  const [query, setQuery] = useState('');
  const [highlighted, setHighlighted] = useState(0);
  const isPlayerLink = editor.isActive('playerLink');

  const matches = useMemo(() => matchPlayers(players, query), [players, query]);

  const pick = (player: Player) => {
    if (!editor.state.selection.empty || isPlayerLink) {
      editor
        .chain()
        .focus()
        .extendMarkRange('playerLink')
        .unsetLink()
        .setMark('playerLink', playerLinkAttrs(player))
        .run();
    } else insertPlayer(editor, player);
    onClose();
  };

  const remove = () => {
    editor.chain().focus().extendMarkRange('playerLink').unsetMark('playerLink').run();
    onClose();
  };

  return (
    <div ref={ref} className={styles.popup}>
      <input
        className={styles.popupInput}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setHighlighted(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlighted((i) => Math.min(i + 1, matches.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlighted((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (matches[highlighted]) pick(matches[highlighted]);
          }
        }}
        placeholder="Search players..."
        autoFocus
      />
      <ul className={styles.playerList} role="listbox">
        {matches.length === 0 && <li className={styles.noPlayers}>No players found</li>}
        {matches.map((player, index) => (
          <li key={player.id}>
            <button
              type="button"
              role="option"
              aria-selected={index === highlighted}
              className={`${styles.playerOption} ${index === highlighted ? styles.highlighted : ''}`}
              onMouseEnter={() => setHighlighted(index)}
              onClick={() => pick(player)}
            >
              <span>{player.name}</span>
              {player.aliasName && player.aliasName !== player.name && (
                <span className={styles.playerAlias}>{player.aliasName}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {isPlayerLink && (
        <div className={styles.popupActions}>
          <button type="button" className={styles.popupButton} onClick={remove}>
            Remove player link
          </button>
        </div>
      )}
    </div>
  );
}
