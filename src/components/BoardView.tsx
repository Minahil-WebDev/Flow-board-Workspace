import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase, type Board, type Column, type Card, type Profile } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Avatar } from '@/components/Avatar';
import { CardDrawer } from '@/components/CardDrawer';
import { MembersPanel } from '@/components/MembersPanel';
import {
  ArrowLeft,
  Plus,
  X,
  MoreHorizontal,
  Trash2,
  Users,
  GripVertical,
  Loader2,
  Pencil,
  Check,
} from 'lucide-react';

type Props = {
  boardId: string;
  onBack: () => void;
};

type DragState = {
  cardId: string;
  fromColumnId: string;
  type: 'card';
} | null;

type ColumnDragState = {
  columnId: string;
  type: 'column';
} | null;

type LiveCursor = {
  userId: string;
  name: string;
  color: string;
  x: number;
  y: number;
};

const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  member: 'Member',
  guest: 'Guest',
};

function midpoint(pos1: number, pos2: number) {
  return (pos1 + pos2) / 2;
}

export function BoardView({ boardId, onBack }: Props) {
  const { profile, user } = useAuth();
  const [board, setBoard] = useState<Board | null>(null);
  const [columns, setColumns] = useState<Column[]>([]);
  const [cards, setCards] = useState<Card[]>([]);
  const [members, setMembers] = useState<(Profile & { role: string })[]>([]);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAddColumn, setShowAddColumn] = useState(false);
  const [newColumnTitle, setNewColumnTitle] = useState('');
  const [editingColumnId, setEditingColumnId] = useState<string | null>(null);
  const [editingColumnTitle, setEditingColumnTitle] = useState('');
  const [editingBoardTitle, setEditingBoardTitle] = useState(false);
  const [boardTitleDraft, setBoardTitleDraft] = useState('');
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [showMembers, setShowMembers] = useState(false);
  const [cursors, setCursors] = useState<Record<string, LiveCursor>>({});
  const [dragState, setDragState] = useState<DragState>(null);
  const [columnDrag, setColumnDrag] = useState<ColumnDragState>(null);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const [dragOverCardId, setDragOverCardId] = useState<string | null>(null);
  const [dragCardPosition, setDragCardPosition] = useState<'before' | 'after'>('before');
  const [dragOverColumnArea, setDragOverColumnArea] = useState<string | null>(null);

  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const cursorThrottle = useRef<number>(0);
  const boardRef = useRef<HTMLDivElement>(null);

  const isAdmin = userRole === 'admin';

  // Load board data
  const loadData = useCallback(async () => {
    if (!user) return;
    const { data: boardData } = await supabase
      .from('boards')
      .select('*')
      .eq('id', boardId)
      .maybeSingle();
    if (!boardData) {
      setLoading(false);
      return;
    }
    setBoard(boardData as Board);
    setBoardTitleDraft((boardData as Board).title);

    const { data: colData } = await supabase
      .from('columns')
      .select('*')
      .eq('board_id', boardId)
      .order('position', { ascending: true });
    setColumns((colData as Column[]) ?? []);

    const { data: cardData } = await supabase
      .from('cards')
      .select('*, column_id')
      .in(
        'column_id',
        (colData as Column[])?.map((c) => c.id) ?? ['00000000-0000-0000-0000-000000000000']
      )
      .order('position', { ascending: true });
    setCards((cardData as Card[]) ?? []);

    // Load members with profiles
    const { data: memberRows } = await supabase
      .from('board_members')
      .select('user_id, role')
      .eq('board_id', boardId);
    if (memberRows && memberRows.length > 0) {
      const { data: profileRows } = await supabase
        .from('profiles')
        .select('*')
        .in(
          'id',
          memberRows.map((m) => m.user_id)
        );
      const merged = (profileRows as Profile[])?.map((p) => ({
        ...p,
        role: memberRows.find((m) => m.user_id === p.id)?.role ?? 'member',
      })) ?? [];
      setMembers(merged);
      const myRole = merged.find((m) => m.id === user.id)?.role;
      if (boardData.owner_id === user.id) {
        setUserRole('admin');
      } else {
        setUserRole(myRole ?? null);
      }
    } else if (boardData.owner_id === user.id) {
      setUserRole('admin');
    }
    setLoading(false);
  }, [boardId, user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Realtime subscriptions
  useEffect(() => {
    if (!user) return;

    const channel = supabase.channel(`board:${boardId}`, {
      config: { broadcast: { self: false } },
    });

    channel
      .on('postgres_changes', { event: '*', schema: 'public', table: 'columns', filter: `board_id=eq.${boardId}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setColumns((prev) => {
              if (prev.some((c) => c.id === (payload.new as Column).id)) return prev;
              return [...prev, payload.new as Column].sort((a, b) => a.position - b.position);
            });
          } else if (payload.eventType === 'UPDATE') {
            setColumns((prev) =>
              prev
                .map((c) => (c.id === (payload.new as Column).id ? (payload.new as Column) : c))
                .sort((a, b) => a.position - b.position)
            );
          } else if (payload.eventType === 'DELETE') {
            const oldCol = payload.old as Column;
            setColumns((prev) => prev.filter((c) => c.id !== oldCol.id));
            setCards((prev) => prev.filter((c) => c.column_id !== oldCol.id));
          }
        }
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cards' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setCards((prev) => {
              if (prev.some((c) => c.id === (payload.new as Card).id)) return prev;
              return [...prev, payload.new as Card].sort((a, b) => a.position - b.position);
            });
          } else if (payload.eventType === 'UPDATE') {
            setCards((prev) =>
              prev
                .map((c) => (c.id === (payload.new as Card).id ? (payload.new as Card) : c))
                .sort((a, b) => a.position - b.position)
            );
          } else if (payload.eventType === 'DELETE') {
            setCards((prev) => prev.filter((c) => c.id !== (payload.old as Card).id));
          }
        }
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'board_members', filter: `board_id=eq.${boardId}` },
        () => {
          loadData();
        }
      )
      .on('broadcast', { event: 'cursor' }, (payload) => {
        const data = payload.payload as LiveCursor;
        if (data.userId === user.id) return;
        setCursors((prev) => ({ ...prev, [data.userId]: data }));
      })
      .on('broadcast', { event: 'cursor_leave' }, (payload) => {
        const data = payload.payload as { userId: string };
        setCursors((prev) => {
          const next = { ...prev };
          delete next[data.userId];
          return next;
        });
      })
      .subscribe();

    channelRef.current = channel;

    return () => {
      if (profile) {
        channel.send({
          type: 'broadcast',
          event: 'cursor_leave',
          payload: { userId: user.id },
        });
      }
      supabase.removeChannel(channel);
    };
  }, [boardId, user, loadData, profile]);

  // Cursor tracking
  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!user || !profile || !boardRef.current) return;
      const now = Date.now();
      if (now - cursorThrottle.current < 50) return;
      cursorThrottle.current = now;
      const rect = boardRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      channelRef.current?.send({
        type: 'broadcast',
        event: 'cursor',
        payload: { userId: user.id, name: profile.display_name, color: profile.avatar_color, x, y },
      });
    },
    [user, profile]
  );

  const handleMouseLeave = useCallback(() => {
    if (!user) return;
    channelRef.current?.send({
      type: 'broadcast',
      event: 'cursor_leave',
      payload: { userId: user.id },
    });
  }, [user]);

  // Column CRUD
  const addColumn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newColumnTitle.trim()) return;
    const maxPos = columns.length > 0 ? Math.max(...columns.map((c) => c.position)) : 0;
    const { data } = await supabase
      .from('columns')
      .insert({ board_id: boardId, title: newColumnTitle.trim(), position: maxPos + 16384 })
      .select()
      .single();
    if (data) {
      setColumns([...columns, data as Column].sort((a, b) => a.position - b.position));
    }
    setShowAddColumn(false);
    setNewColumnTitle('');
  };

  const renameColumn = async (columnId: string) => {
    if (!editingColumnTitle.trim()) return;
    await supabase.from('columns').update({ title: editingColumnTitle.trim() }).eq('id', columnId);
    setColumns(
      columns.map((c) => (c.id === columnId ? { ...c, title: editingColumnTitle.trim() } : c))
    );
    setEditingColumnId(null);
  };

  const deleteColumn = async (columnId: string) => {
    if (!confirm('Delete this column and all its cards?')) return;
    await supabase.from('columns').delete().eq('id', columnId);
    setColumns(columns.filter((c) => c.id !== columnId));
    setCards(cards.filter((c) => c.column_id !== columnId));
  };

  const saveBoardTitle = async () => {
    if (!board || !boardTitleDraft.trim()) return;
    await supabase.from('boards').update({ title: boardTitleDraft.trim() }).eq('id', boardId);
    setBoard({ ...board, title: boardTitleDraft.trim() });
    setEditingBoardTitle(false);
  };

  // Card CRUD
  const addCard = async (columnId: string, title: string) => {
    if (!title.trim()) return;
    const colCards = cards.filter((c) => c.column_id === columnId);
    const maxPos = colCards.length > 0 ? Math.max(...colCards.map((c) => c.position)) : 0;
    const { data } = await supabase
      .from('cards')
      .insert({ column_id: columnId, title: title.trim(), position: maxPos + 16384 })
      .select()
      .single();
    if (data) {
      setCards([...cards, data as Card].sort((a, b) => a.position - b.position));
    }
  };

  const moveCard = async (
    cardId: string,
    toColumnId: string,
    newPosition: number
  ) => {
    await supabase
      .from('cards')
      .update({ column_id: toColumnId, position: newPosition })
      .eq('id', cardId);
  };

  // Drag handlers
  const onCardDragStart = (e: React.DragEvent, card: Card) => {
    setDragState({ cardId: card.id, fromColumnId: card.column_id, type: 'card' });
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', card.id);
  };

  const onCardDragEnd = () => {
    setDragState(null);
    setDragOverColumn(null);
    setDragOverCardId(null);
    setDragOverColumnArea(null);
  };

  const onCardDragOver = (e: React.DragEvent, card: Card) => {
    if (!dragState || dragState.type !== 'card') return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    setDragOverColumn(card.column_id);
    setDragOverCardId(card.id);
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    setDragCardPosition(e.clientY < midY ? 'before' : 'after');
  };

  const onColumnAreaDragOver = (e: React.DragEvent, columnId: string) => {
    if (!dragState || dragState.type !== 'card') return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverColumn !== columnId) {
      setDragOverColumn(columnId);
    }
    setDragOverColumnArea(columnId);
  };

  const onCardDrop = async (e: React.DragEvent, targetCard: Card) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragState || dragState.type !== 'card') return;
    const draggedCard = cards.find((c) => c.id === dragState.cardId);
    if (!draggedCard || draggedCard.id === targetCard.id) {
      onCardDragEnd();
      return;
    }

    const toColumnId = targetCard.column_id;
    const colCards = cards
      .filter((c) => c.column_id === toColumnId && c.id !== draggedCard.id)
      .sort((a, b) => a.position - b.position);

    const targetIndex = colCards.findIndex((c) => c.id === targetCard.id);
    let newPos: number;
    if (dragCardPosition === 'before') {
      if (targetIndex === 0) {
        newPos = targetCard.position / 2;
      } else {
        newPos = midpoint(colCards[targetIndex - 1].position, targetCard.position);
      }
    } else {
      if (targetIndex === colCards.length - 1) {
        newPos = targetCard.position + 16384;
      } else {
        newPos = midpoint(targetCard.position, colCards[targetIndex + 1].position);
      }
    }

    // Optimistic update
    setCards((prev) =>
      prev
        .map((c) =>
          c.id === draggedCard.id ? { ...c, column_id: toColumnId, position: newPos } : c
        )
        .sort((a, b) => a.position - b.position)
    );
    await moveCard(draggedCard.id, toColumnId, newPos);
    onCardDragEnd();
  };

  const onColumnAreaDrop = async (e: React.DragEvent, columnId: string) => {
    if (!dragState || dragState.type !== 'card') return;
    if (dragOverCardId) {
      // handled by card drop
      return;
    }
    e.preventDefault();
    const draggedCard = cards.find((c) => c.id === dragState.cardId);
    if (!draggedCard) {
      onCardDragEnd();
      return;
    }
    const colCards = cards.filter((c) => c.column_id === columnId && c.id !== draggedCard.id);
    if (colCards.length === 0) {
      const newPos = 16384;
      setCards((prev) =>
        prev
          .map((c) =>
            c.id === draggedCard.id ? { ...c, column_id: columnId, position: newPos } : c
          )
          .sort((a, b) => a.position - b.position)
      );
      await moveCard(draggedCard.id, columnId, newPos);
    } else {
      const maxPos = Math.max(...colCards.map((c) => c.position));
      const newPos = maxPos + 16384;
      setCards((prev) =>
        prev
          .map((c) =>
            c.id === draggedCard.id ? { ...c, column_id: columnId, position: newPos } : c
          )
          .sort((a, b) => a.position - b.position)
      );
      await moveCard(draggedCard.id, columnId, newPos);
    }
    onCardDragEnd();
  };

  // Column drag (reorder)
  const onColumnDragStart = (e: React.DragEvent, col: Column) => {
    setColumnDrag({ columnId: col.id, type: 'column' });
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', `col:${col.id}`);
  };

  const onColumnDragEnd = () => {
    setColumnDrag(null);
    setDragOverColumnArea(null);
  };

  const onColumnHeaderDragOver = (e: React.DragEvent, col: Column) => {
    if (!columnDrag || columnDrag.type !== 'column') return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverColumnArea(col.id);
  };

  const onColumnHeaderDrop = async (e: React.DragEvent, targetCol: Column) => {
    e.preventDefault();
    if (!columnDrag || columnDrag.type !== 'column') return;
    const draggedCol = columns.find((c) => c.id === columnDrag.columnId);
    if (!draggedCol || draggedCol.id === targetCol.id) {
      onColumnDragEnd();
      return;
    }
    const sorted = [...columns].sort((a, b) => a.position - b.position);
    const fromIdx = sorted.findIndex((c) => c.id === draggedCol.id);
    const toIdx = sorted.findIndex((c) => c.id === targetCol.id);
    let newPos: number;
    if (toIdx === 0) {
      newPos = sorted[0].position / 2;
    } else if (toIdx === sorted.length - 1) {
      newPos = sorted[sorted.length - 1].position + 16384;
    } else {
      const prev = sorted[Math.min(fromIdx, toIdx) - 1] ?? sorted[toIdx - 1];
      const next = sorted[Math.max(fromIdx, toIdx) + 1] ?? sorted[toIdx + 1];
      if (fromIdx < toIdx) {
        newPos = midpoint(targetCol.position, next.position);
      } else {
        newPos = midpoint(prev.position, targetCol.position);
      }
    }
    setColumns((prev) =>
      prev
        .map((c) => (c.id === draggedCol.id ? { ...c, position: newPos } : c))
        .sort((a, b) => a.position - b.position)
    );
    await supabase.from('columns').update({ position: newPos }).eq('id', draggedCol.id);
    onColumnDragEnd();
  };

  const openCard = cards.find((c) => c.id === openCardId) || null;

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-slate-400 animate-spin" />
      </div>
    );
  }

  if (!board) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center text-slate-300">
        <p>Board not found or you don't have access.</p>
        <button onClick={onBack} className="mt-4 text-emerald-400 hover:underline">
          Back to dashboard
        </button>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen bg-slate-100 flex flex-col"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      {/* Top bar */}
      <header className="bg-white border-b border-slate-200 px-4 py-2.5 flex items-center justify-between shrink-0 z-20">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={onBack}
            className="p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            {editingBoardTitle ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={boardTitleDraft}
                  onChange={(e) => setBoardTitleDraft(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && saveBoardTitle()}
                  className="font-bold text-slate-900 text-lg bg-transparent border-b-2 border-emerald-500 focus:outline-none min-w-0"
                  autoFocus
                />
                <button onClick={saveBoardTitle} className="text-emerald-600 p-1">
                  <Check className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 group">
                <h1 className="font-bold text-slate-900 text-lg truncate">{board.title}</h1>
                {isAdmin && (
                  <button
                    onClick={() => {
                      setBoardTitleDraft(board.title);
                      setEditingBoardTitle(true);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-slate-600 transition-opacity"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
            {board.description && (
              <p className="text-xs text-slate-500 truncate">{board.description}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex -space-x-2">
            {members.slice(0, 4).map((m) => (
              <Avatar key={m.id} profile={m} size="sm" ring />
            ))}
            {members.length > 4 && (
              <div className="w-8 h-8 rounded-full bg-slate-200 ring-2 ring-white flex items-center justify-center text-xs font-semibold text-slate-600">
                +{members.length - 4}
              </div>
            )}
          </div>
          <button
            onClick={() => setShowMembers(true)}
            className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg transition-colors"
          >
            <Users className="w-4 h-4" />
            <span className="hidden sm:inline">Members</span>
          </button>
        </div>
      </header>

      {/* Board area */}
      <div ref={boardRef} className="flex-1 overflow-x-auto overflow-y-hidden p-4 relative">
        <div className="flex gap-3 h-full items-start min-w-min">
          {columns.map((col) => {
            const colCards = cards
              .filter((c) => c.column_id === col.id)
              .sort((a, b) => a.position - b.position);
            return (
              <div
                key={col.id}
                className="w-72 shrink-0 bg-slate-200/70 rounded-xl flex flex-col max-h-full"
                onDragOver={(e) => onColumnAreaDragOver(e, col.id)}
                onDrop={(e) => onColumnAreaDrop(e, col.id)}
              >
                {/* Column header */}
                <div
                  className="px-3 pt-3 pb-2 flex items-center justify-between cursor-grab active:cursor-grabbing"
                  draggable={isAdmin}
                  onDragStart={(e) => onColumnDragStart(e, col)}
                  onDragEnd={onColumnDragEnd}
                  onDragOver={(e) => onColumnHeaderDragOver(e, col)}
                  onDrop={(e) => onColumnHeaderDrop(e, col)}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {isAdmin && <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                    {editingColumnId === col.id ? (
                      <input
                        type="text"
                        value={editingColumnTitle}
                        onChange={(e) => setEditingColumnTitle(e.target.value)}
                        onBlur={() => renameColumn(col.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') renameColumn(col.id);
                          if (e.key === 'Escape') setEditingColumnId(null);
                        }}
                        className="font-semibold text-sm text-slate-800 bg-white border border-emerald-500 rounded px-1.5 py-0.5 focus:outline-none w-full"
                        autoFocus
                      />
                    ) : (
                      <h3
                        className="font-semibold text-sm text-slate-800 truncate cursor-text"
                        onClick={() => {
                          if (isAdmin) {
                            setEditingColumnId(col.id);
                            setEditingColumnTitle(col.title);
                          }
                        }}
                      >
                        {col.title}
                      </h3>
                    )}
                    <span className="text-xs text-slate-500 bg-slate-300/60 px-1.5 py-0.5 rounded-full shrink-0">
                      {colCards.length}
                    </span>
                  </div>
                  {isAdmin && (
                    <div className="group/menu relative shrink-0">
                      <button className="p-1 text-slate-400 hover:text-slate-600 rounded">
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                      <div className="absolute right-0 top-full mt-1 bg-white rounded-lg shadow-lg border border-slate-200 py-1 hidden group-hover/menu:block z-10 min-w-[120px]">
                        <button
                          onClick={() => deleteColumn(col.id)}
                          className="w-full text-left px-3 py-1.5 text-sm text-rose-600 hover:bg-rose-50 flex items-center gap-2"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Cards */}
                <div
                  className={`flex-1 overflow-y-auto px-2 pb-2 space-y-2 min-h-[80px] rounded-b-xl transition-colors ${
                    dragOverColumn === col.id && dragState?.type === 'card'
                      ? 'bg-emerald-100/50'
                      : ''
                  } ${
                    dragOverColumnArea === col.id && columnDrag?.type === 'column'
                      ? 'ring-2 ring-sky-400'
                      : ''
                  }`}
                >
                  {colCards.map((card) => {
                    const assignee = members.find((m) => m.id === card.assignee_id);
                    return (
                      <div
                        key={card.id}
                        draggable={true}
                        onDragStart={(e) => onCardDragStart(e, card)}
                        onDragEnd={onCardDragEnd}
                        onDragOver={(e) => onCardDragOver(e, card)}
                        onDrop={(e) => onCardDrop(e, card)}
                        onClick={() => setOpenCardId(card.id)}
                        className={`bg-white rounded-lg p-3 shadow-sm border cursor-pointer hover:shadow-md hover:border-slate-300 transition-all group ${
                          dragState?.cardId === card.id ? 'opacity-40' : ''
                        } ${
                          dragOverCardId === card.id
                            ? dragCardPosition === 'before'
                              ? 'border-t-2 border-t-emerald-500'
                              : 'border-b-2 border-b-emerald-500'
                            : 'border-slate-200'
                        }`}
                      >
                        <p className="text-sm text-slate-800 font-medium leading-snug mb-2">
                          {card.title}
                        </p>
                        {card.description && (
                          <p className="text-xs text-slate-500 line-clamp-2 mb-2">
                            {card.description}
                          </p>
                        )}
                        {assignee && (
                          <div className="flex items-center justify-between mt-1">
                            <span className="text-[10px] text-slate-400">
                              {ROLE_LABELS[members.find((m) => m.id === assignee.id)?.role ?? ''] ?? ''}
                            </span>
                            <Avatar profile={assignee} size="xs" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <AddCardForm onAdd={(title) => addCard(col.id, title)} />
                </div>
              </div>
            );
          })}

          {/* Add column */}
          {isAdmin && (
            <div className="w-72 shrink-0">
              {showAddColumn ? (
                <form
                  onSubmit={addColumn}
                  className="bg-slate-200/70 rounded-xl p-3"
                >
                  <input
                    type="text"
                    value={newColumnTitle}
                    onChange={(e) => setNewColumnTitle(e.target.value)}
                    placeholder="Enter column title..."
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
                    autoFocus
                  />
                  <div className="flex gap-2 mt-2">
                    <button
                      type="submit"
                      className="bg-slate-900 text-white text-sm font-medium px-3 py-1.5 rounded-lg hover:bg-slate-800 transition-colors"
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddColumn(false);
                        setNewColumnTitle('');
                      }}
                      className="text-slate-500 hover:text-slate-700 p-1.5"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  onClick={() => setShowAddColumn(true)}
                  className="w-full bg-white/50 hover:bg-white border border-dashed border-slate-300 text-slate-500 hover:text-slate-700 rounded-xl py-3 flex items-center justify-center gap-2 text-sm font-medium transition-all"
                >
                  <Plus className="w-4 h-4" />
                  Add Column
                </button>
              )}
            </div>
          )}
        </div>

        {/* Live cursors */}
        {Object.values(cursors).map((cursor) => (
          <div
            key={cursor.userId}
            className="absolute pointer-events-none transition-all duration-75 ease-out z-30"
            style={{ left: cursor.x, top: cursor.y }}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" className="drop-shadow-sm">
              <path
                d="M3 2L17 8L10 10L8 17L3 2Z"
                fill={cursor.color}
                stroke="white"
                strokeWidth="1"
              />
            </svg>
            <div
              className="absolute top-4 left-3 px-1.5 py-0.5 rounded text-[10px] font-medium text-white whitespace-nowrap"
              style={{ backgroundColor: cursor.color }}
            >
              {cursor.name}
            </div>
          </div>
        ))}
      </div>

      {/* Card drawer */}
      {openCard && (
        <CardDrawer
          card={openCard}
          boardId={boardId}
          members={members}
          onClose={() => setOpenCardId(null)}
          isAdmin={isAdmin}
        />
      )}

      {/* Members panel */}
      {showMembers && (
        <MembersPanel
          boardId={boardId}
          ownerId={board.owner_id}
          members={members}
          isAdmin={isAdmin}
          onClose={() => {
            setShowMembers(false);
            loadData();
          }}
        />
      )}
    </div>
  );
}

function AddCardForm({ onAdd }: { onAdd: (title: string) => void }) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAdd(title.trim());
    setTitle('');
    setAdding(false);
  };

  if (adding) {
    return (
      <form onSubmit={submit} className="pt-1">
        <textarea
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) submit(e);
            if (e.key === 'Escape') {
              setAdding(false);
              setTitle('');
            }
          }}
          placeholder="Enter card title..."
          className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40 resize-none"
          rows={2}
          autoFocus
        />
        <div className="flex gap-2 mt-1.5">
          <button
            type="submit"
            className="bg-slate-900 text-white text-xs font-medium px-2.5 py-1 rounded-lg hover:bg-slate-800"
          >
            Add Card
          </button>
          <button
            type="button"
            onClick={() => {
              setAdding(false);
              setTitle('');
            }}
            className="text-slate-400 hover:text-slate-600 p-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </form>
    );
  }

  return (
    <button
      onClick={() => setAdding(true)}
      className="w-full text-left text-xs text-slate-500 hover:text-slate-700 hover:bg-slate-200/50 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5 transition-colors"
    >
      <Plus className="w-3.5 h-3.5" /> Add a card
    </button>
  );
}
