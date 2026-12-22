'use client';

import { useState, useEffect } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { AdminHubTabs } from '@/components/admin/AdminHubTabs';
import { getApiUrl } from '@/lib/site-config';
import { Button, buttonClassName } from '@/components/ui/Button';
import { Input, Field, fieldControlClassName } from '@/components/ui/Input';
import { useAppFeedback } from '@/components/feedback/AppFeedback';

function api(path: string) {
  return `${getApiUrl()}/chat${path.startsWith('/') ? path : `/${path}`}`;
}

function getToken() {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('token');
}

function authHeaders() {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` };
}

type Tab = 'flagged' | 'bans' | 'rooms';

interface FlaggedMessage {
  id: number;
  content: string;
  flagged_count: number;
  report_count: number;
  created_at: string;
  user_id: number;
  username: string;
  chat_warnings: number;
  room_name: string;
}

interface Ban {
  id: number;
  ban_type: string;
  reason: string;
  expires_at: string | null;
  is_active: boolean;
  created_at: string;
  user_id: number;
  username: string;
}

interface Room {
  id: number;
  slug: string;
  name: string;
  description: string;
  icon: string;
  isActive: boolean;
  sortOrder: number;
}

export default function AdminChatPage() {
  const { notify, askConfirm } = useAppFeedback();
  const [tab, setTab] = useState<Tab>('flagged');
  const [flagged, setFlagged] = useState<FlaggedMessage[]>([]);
  const [bans, setBans] = useState<Ban[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState('');

  // Ban modal state
  const [banModal, setBanModal] = useState<{ userId: number; username: string } | null>(null);
  const [banType, setBanType] = useState<'mute' | 'ban'>('mute');
  const [banDuration, setBanDuration] = useState('60');
  const [banReason, setBanReason] = useState('');

  // Room edit state
  const [editRoom, setEditRoom] = useState<Room | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  };

  useEffect(() => {
    if (tab === 'flagged') loadFlagged();
    if (tab === 'bans') loadBans();
    if (tab === 'rooms') loadRooms();
  }, [tab]);

  const loadFlagged = async () => {
    setLoading(true);
    try {
      const res = await fetch(api('/admin/flagged'), { headers: authHeaders() });
      const data = res.ok ? await res.json() : null;
      const rows = data?.data;
      setFlagged(Array.isArray(rows) ? rows : []);
    } catch {
      setFlagged([]);
    }
    setLoading(false);
  };

  const loadBans = async () => {
    setLoading(true);
    try {
      const res = await fetch(api('/admin/bans'), { headers: authHeaders() });
      const data = res.ok ? await res.json() : null;
      const rows = data?.data;
      setBans(Array.isArray(rows) ? rows : []);
    } catch {
      setBans([]);
    }
    setLoading(false);
  };

  const loadRooms = async () => {
    setLoading(true);
    try {
      const res = await fetch(api('/admin/rooms'), { headers: authHeaders() });
      const data = res.ok ? await res.json() : null;
      setRooms(Array.isArray(data) ? data : []);
    } catch {
      setRooms([]);
    }
    setLoading(false);
  };

  const deleteMessage = async (id: number) => {
    if (!(await askConfirm('Delete this message?'))) return;
    await fetch(api(`/admin/messages/${id}`), {
      method: 'DELETE',
      headers: authHeaders(),
      body: JSON.stringify({ reason: 'Admin moderation' }),
    });
    setFlagged((prev) => prev.filter((m) => m.id !== id));
    showToast('Message deleted');
  };

  const openBanModal = (userId: number, username: string) => {
    setBanModal({ userId, username });
    setBanType('mute');
    setBanDuration('60');
    setBanReason('');
  };

  const submitBan = async () => {
    if (!banModal) return;
    await fetch(api(`/admin/users/${banModal.userId}/ban`), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        type: banType,
        duration: banType === 'ban' && banDuration === 'permanent' ? null : parseInt(banDuration),
        reason: banReason || 'Admin moderation',
      }),
    });
    setBanModal(null);
    showToast(`${banModal.username} ${banType === 'mute' ? 'muted' : 'banned'} successfully`);
    if (tab === 'flagged') loadFlagged();
    if (tab === 'bans') loadBans();
  };

  const liftBan = async (userId: number, username: string) => {
    if (!(await askConfirm(`Lift ban for ${username}?`))) return;
    await fetch(api(`/admin/users/${userId}/ban`), {
      method: 'DELETE',
      headers: authHeaders(),
    });
    setBans((prev) => prev.filter((b) => b.user_id !== userId));
    showToast(`Ban lifted for ${username}`);
  };

  const saveRoom = async () => {
    if (!editRoom) return;
    await fetch(api(`/admin/rooms/${editRoom.id}`), {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({
        name: editRoom.name,
        description: editRoom.description,
        isActive: editRoom.isActive,
      }),
    });
    setRooms((prev) => prev.map((r) => (r.id === editRoom.id ? editRoom : r)));
    setEditRoom(null);
    showToast('Room updated');
  };

  const TABS: { id: Tab; label: string }[] = [
    { id: 'flagged', label: 'Flagged Messages' },
    { id: 'bans', label: 'Active Bans' },
    { id: 'rooms', label: 'Room Management' },
  ];

  return (
    <div className="min-h-screen flex bg-[var(--bg)] text-[var(--text)] w-full min-w-0 max-w-full overflow-x-hidden">
      <AdminSidebar />

      <main className="admin-main-sibling section-ux-admin-chat min-w-0">
        <div className="mb-4">
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text)]">Chat Moderation</h1>
          <p className="text-[var(--text-muted)] text-sm mt-1">Manage community chat rooms, moderate messages, and handle user bans.</p>
        </div>
        <AdminHubTabs hub="moderation" />

        {/* Toast */}
        {toast && (
          <div className="fixed top-4 right-4 z-50 bg-[var(--primary)] text-white px-4 py-2 rounded-sm shadow-lg text-sm">
            {toast}
          </div>
        )}

        {/* Tabs */}
        <div className="flex flex-wrap gap-2 mb-6 border-b border-[var(--separator)] pb-0">
          {TABS.map((t) => (
            <button type="button"
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex-1 min-w-[min(100%,9rem)] sm:flex-none px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors text-center ${
                tab === t.id
                  ? 'border-[var(--primary)] text-[var(--primary)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {loading && (
          <div className="text-center py-12 text-[var(--text-tertiary)]">Loading...</div>
        )}

        {/* ── Flagged Messages ── */}
        {tab === 'flagged' && !loading && (
          <div className="space-y-3">
            {flagged.length === 0 ? (
              <div className="text-center py-12 bg-[var(--card)] rounded-xl">
                <p className="text-[var(--text-muted)]">No flagged messages — community is clean!</p>
              </div>
            ) : (
              flagged.map((msg) => (
                <div key={msg.id} className="bg-[var(--card)] rounded-xl p-4 border border-[var(--separator)]">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1.5">
                        <span className="font-semibold text-sm">{msg.username}</span>
                        <span className="text-xs bg-[var(--fill-secondary)] px-2 py-0.5 rounded text-[var(--text-muted)]">
                          {msg.room_name}
                        </span>
                        <span className="text-xs text-red-400 bg-red-900/30 px-2 py-0.5 rounded">
                          {msg.flagged_count} flags · {msg.report_count} reports
                        </span>
                        {msg.chat_warnings > 0 && (
                          <span className="text-xs text-amber-400">{msg.chat_warnings} warnings</span>
                        )}
                      </div>
                      <p className="text-[var(--text)] text-sm bg-[var(--fill-secondary)] rounded-sm px-3 py-2">{msg.content}</p>
                      <p className="text-xs text-[var(--text-tertiary)] mt-1">
                        {new Date(msg.created_at).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex flex-row sm:flex-col gap-2 shrink-0 w-full sm:w-auto">
                      <button
                        type="button"
                        onClick={() => deleteMessage(msg.id)}
                        className="flex-1 sm:flex-none bg-[var(--destructive)] hover:opacity-90 text-white text-xs px-3 py-1.5 rounded-sm"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => openBanModal(msg.user_id, msg.username)}
                        className="flex-1 sm:flex-none bg-[var(--fill-secondary)] hover:bg-[var(--border)] text-[var(--text)] text-xs px-3 py-1.5 rounded-sm"
                      >
                        Mute/Ban
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* ── Active Bans ── */}
        {tab === 'bans' && !loading && (
          <div>
            <div className="flex justify-stretch sm:justify-end mb-4">
              <button
                type="button"
                onClick={() => setBanModal({ userId: 0, username: '' })}
                className={buttonClassName({ size: 'sm', className: 'w-full sm:w-auto' })}
              >
                + Issue Ban
              </button>
            </div>
            {bans.length === 0 ? (
              <div className="text-center py-12 bg-[var(--card)] rounded-xl">
                <p className="text-[var(--text-muted)]">No active bans</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[var(--text-muted)] border-b border-[var(--separator)]">
                      <th className="pb-3 pr-4">User</th>
                      <th className="pb-3 pr-4">Type</th>
                      <th className="pb-3 pr-4">Reason</th>
                      <th className="pb-3 pr-4">Expires</th>
                      <th className="pb-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {bans.map((ban) => (
                      <tr key={ban.id} className="py-3">
                        <td className="py-3 pr-4 font-medium">{ban.username}</td>
                        <td className="py-3 pr-4">
                          <span className={`px-2 py-0.5 rounded text-xs font-bold ${
                            ban.ban_type === 'ban' ? 'bg-red-900 text-red-300' : 'bg-amber-900 text-amber-300'
                          }`}>
                            {ban.ban_type.toUpperCase()}
                          </span>
                        </td>
                        <td className="py-3 pr-4 text-[var(--text-muted)]">{ban.reason || '—'}</td>
                        <td className="py-3 pr-4 text-[var(--text-muted)]">
                          {ban.expires_at ? new Date(ban.expires_at).toLocaleDateString() : 'Permanent'}
                        </td>
                        <td className="py-3">
                          <button type="button"
                            onClick={() => liftBan(ban.user_id, ban.username)}
                            className="text-[var(--primary)] hover:opacity-80 text-xs underline"
                          >
                            Lift ban
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ── Room Management ── */}
        {tab === 'rooms' && !loading && (
          <div className="space-y-3">
            {rooms.map((room) => (
              <div key={room.id} className="bg-[var(--card)] rounded-xl p-4 border border-[var(--separator)] flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-2xl">{room.icon}</span>
                  <div>
                    <div className="font-medium flex items-center gap-2">
                      {room.name}
                      <span className={`text-xs px-2 py-0.5 rounded ${
                        room.isActive ? 'bg-emerald-900 text-emerald-300' : 'bg-red-900 text-red-300'
                      }`}>
                        {room.isActive ? 'Active' : 'Closed'}
                      </span>
                    </div>
                    <p className="text-sm text-[var(--text-muted)]">{room.description}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditRoom({ ...room })}
                  className="w-full sm:w-auto shrink-0 bg-[var(--fill-secondary)] hover:bg-[var(--border)] text-[var(--text)] text-sm px-3 py-1.5 rounded-sm text-center"
                >
                  Edit
                </button>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Ban modal */}
      {banModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
          <div className="bg-[var(--card)] rounded-xl p-6 w-full max-w-md border border-[var(--border)]">
            <h3 className="font-bold text-lg mb-4">
              {banModal.username ? `Mute / Ban ${banModal.username}` : 'Issue Ban'}
            </h3>

            {!banModal.username && (
              <div className="mb-4">
                <Input
                  id="admin-chat-ban-user"
                  label="Username or User ID"
                  type="text"
                  placeholder="Enter username or ID"
                  onChange={(e) => setBanModal({ ...banModal, username: e.target.value, userId: parseInt(e.target.value) || 0 })}
                />
              </div>
            )}

            <div className="mb-4">
              <label className="block text-sm text-[var(--text-muted)] mb-1">Action</label>
              <div className="flex gap-2">
                {(['mute', 'ban'] as const).map((t) => (
                  <button type="button"
                    key={t}
                    onClick={() => setBanType(t)}
                    className={`flex-1 py-2 rounded-lg text-sm font-medium border ${
                      banType === t ? 'bg-[var(--primary)] border-[var(--primary)] text-white' : 'border-[var(--border)] text-[var(--text-muted)]'
                    }`}
                  >
                    {t === 'mute' ? 'Mute' : 'Ban'}
                  </button>
                ))}
              </div>
            </div>

            <div className="mb-4">
              <Field label="Duration" htmlFor="admin-chat-ban-duration">
                <select
                  id="admin-chat-ban-duration"
                  value={banDuration}
                  onChange={(e) => setBanDuration(e.target.value)}
                  className={fieldControlClassName()}
                >
                <option value="30">30 minutes</option>
                <option value="60">1 hour</option>
                <option value="1440">24 hours</option>
                <option value="10080">7 days</option>
                <option value="43200">30 days</option>
                {banType === 'ban' && <option value="permanent">Permanent</option>}
                </select>
              </Field>
            </div>

            <div className="mb-6">
              <Input
                id="admin-chat-ban-reason"
                label="Reason"
                type="text"
                value={banReason}
                onChange={(e) => setBanReason(e.target.value)}
                placeholder="Reason for action..."
              />
            </div>

            <div className="flex gap-3">
              <button type="button"
                onClick={submitBan}
                className="flex-1 bg-[var(--destructive)] hover:opacity-90 text-white py-2 rounded-[var(--radius-sm)] font-medium text-sm"
              >
                Confirm {banType === 'mute' ? 'Mute' : 'Ban'}
              </button>
              <button type="button"
                onClick={() => setBanModal(null)}
                className="flex-1 bg-[var(--fill-secondary)] hover:bg-[var(--border)] text-[var(--text)] py-2 rounded-[var(--radius-sm)] font-medium text-sm"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Room edit modal */}
      {editRoom && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
          <div className="bg-[var(--card)] rounded-xl p-6 w-full max-w-md border border-[var(--border)]">
            <h3 className="font-bold text-lg mb-4">Edit Room: {editRoom.icon} {editRoom.name}</h3>

            <div className="mb-4">
              <Input
                id="admin-chat-room-name"
                label="Room Name"
                type="text"
                value={editRoom.name}
                onChange={(e) => setEditRoom({ ...editRoom, name: e.target.value })}
              />
            </div>

            <div className="mb-4">
              <Input
                id="admin-chat-room-description"
                label="Description"
                type="text"
                value={editRoom.description || ''}
                onChange={(e) => setEditRoom({ ...editRoom, description: e.target.value })}
              />
            </div>

            <div className="mb-6 flex items-center gap-3">
              <label className="text-sm text-[var(--text-muted)]">Room Status</label>
              <button type="button"
                onClick={() => setEditRoom({ ...editRoom, isActive: !editRoom.isActive })}
                className={`px-4 py-1.5 rounded-sm text-sm font-medium ${
                  editRoom.isActive ? 'bg-emerald-700 text-white' : 'bg-red-800 text-white'
                }`}
              >
                {editRoom.isActive ? '✓ Active' : '✗ Closed'}
              </button>
            </div>

            <div className="flex gap-3">
              <button type="button"
                onClick={saveRoom}
                className={buttonClassName({ className: 'flex-1' })}
              >
                Save Changes
              </button>
              <button type="button"
                onClick={() => setEditRoom(null)}
                className="flex-1 bg-[var(--fill-secondary)] hover:bg-[var(--border)] text-[var(--text)] py-2 rounded-[var(--radius-sm)] font-medium text-sm"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
