/**
 * ScoreTrack 4 - 4-Player Game Tracker
 * Pure Vanilla JS Application
 */

// ============================================================================
// State & Storage Keys
// ============================================================================
const STORAGE_KEYS = {
  PLAYERS: 'scoretrack_players',
  SESSIONS: 'scoretrack_sessions',
  MATCHES: 'scoretrack_matches',
  CURRENT_SESSION: 'scoretrack_current_session_id',
  DEVICE_ID: 'scoretrack_device_id',
  SCORING_RULES: 'scoretrack_scoring_rules',
};

let state = {
  players: [],        // [{ id, name, createdAt }]
  sessions: [],       // [{ id, date, location, playerIds: [id1, id2, id3, id4], createdAt, activeEditor: { deviceId, timestamp } }]
  matches: [],        // [{ id, sessionId, roundNumber, inputMode, ruleId, records: [{ playerId, score, rawScore, rank, manualRank, isYakitori, tobiRole }] }]
  scoringRules: [],   // [{ id, name, isDefault, startingPoints, returnPoints, uma, rounding, tieBreak, inputUnit, tobiEnabled, tobiPoints, yakitoriEnabled, yakitoriPoints, yakitoriDistribution }]
  currentSessionId: null,
  activeTab: 'session',
  isSessionLockedMode: false, // URLパラメータ (?session=xxx) による担当卓固定モード
  lockedSessionId: null,
  myDeviceId: null,
  statsSelectedLocations: [], // 空配列 = すべての場所・卓
  statsSort: {
    column: 'totalScore',
    direction: 'desc'
  },
  settlementHistorySort: {
    column: 'finalNet',
    direction: 'desc'
  }
};

const SEAT_LABELS = ['東 (起家)', '南', '西', '北'];
const SEAT_SHORT = ['東', '南', '西', '北'];
const SEAT_BORDER_CLASSES = ['seat-east', 'seat-south', 'seat-west', 'seat-north'];
const SEAT_COLORS = ['text-blue-400', 'text-red-400', 'text-amber-400', 'text-emerald-400'];

// ============================================================================
// Initialization & Loading
// ============================================================================
document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  initDeviceId();
  loadData();
  parseAppUrlParams();

  // If completely fresh with no players, set default initial players & session
  if (state.players.length === 0) {
    initializeDefaultData();
  }

  // Ensure currentSessionId is valid
  if (!state.currentSessionId || !state.sessions.some(s => s.id === state.currentSessionId)) {
    if (state.sessions.length > 0) {
      state.currentSessionId = state.sessions[0].id;
    }
  }

  renderAll();
  lucide.createIcons();

  // Initialize Supabase Cloud Sync
  initSupabase();
});

// ============================================================================
// Theme Management (Dark / Light Mode)
// ============================================================================
const THEME_STORAGE_KEY = 'scoretrack_theme';

function initTheme() {
  const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
  // Default to dark if not set
  if (savedTheme === 'light') {
    document.documentElement.classList.remove('dark');
  } else {
    document.documentElement.classList.add('dark');
  }
  updateThemeIcons();
}

function toggleTheme() {
  const isDark = document.documentElement.classList.contains('dark');
  if (isDark) {
    document.documentElement.classList.remove('dark');
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    showToast('ライトモードに切り替えました', 'info');
  } else {
    document.documentElement.classList.add('dark');
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    showToast('ダークモードに切り替えました', 'info');
  }
  updateThemeIcons();
}

function updateThemeIcons() {
  const isDark = document.documentElement.classList.contains('dark');
  const sunIcon = document.getElementById('theme-icon-sun');
  const moonIcon = document.getElementById('theme-icon-moon');
  if (sunIcon && moonIcon) {
    if (isDark) {
      sunIcon.classList.add('hidden');
      moonIcon.classList.remove('hidden');
    } else {
      sunIcon.classList.remove('hidden');
      moonIcon.classList.add('hidden');
    }
  }
  lucide.createIcons();
}

function loadData() {
  try {
    const p = localStorage.getItem(STORAGE_KEYS.PLAYERS);
    const s = localStorage.getItem(STORAGE_KEYS.SESSIONS);
    const m = localStorage.getItem(STORAGE_KEYS.MATCHES);
    const curr = localStorage.getItem(STORAGE_KEYS.CURRENT_SESSION);
    const r = localStorage.getItem(STORAGE_KEYS.SCORING_RULES);

    state.players = p ? JSON.parse(p) : [];
    state.sessions = s ? JSON.parse(s) : [];
    state.matches = m ? JSON.parse(m) : [];
    state.currentSessionId = curr || (state.sessions[0]?.id || null);
    state.scoringRules = r ? JSON.parse(r) : [];
    ensureScoringRules();
  } catch (err) {
    console.error('Failed to load localStorage data', err);
    ensureScoringRules();
    showToast('データの読み込みに失敗しました', 'error');
  }
}

function saveData() {
  try {
    localStorage.setItem(STORAGE_KEYS.PLAYERS, JSON.stringify(state.players));
    localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(state.sessions));
    localStorage.setItem(STORAGE_KEYS.MATCHES, JSON.stringify(state.matches));
    localStorage.setItem(STORAGE_KEYS.SCORING_RULES, JSON.stringify(state.scoringRules));
    if (state.currentSessionId) {
      localStorage.setItem(STORAGE_KEYS.CURRENT_SESSION, state.currentSessionId);
    }
  } catch (err) {
    console.error('Failed to save to localStorage', err);
    showToast('データの保存に失敗しました', 'error');
  }
}

// ============================================================================
// Device ID & Session Editor Lock (排他制御・二重入力防止)
// ============================================================================
function initDeviceId() {
  let id = localStorage.getItem(STORAGE_KEYS.DEVICE_ID);
  if (!id) {
    id = 'dev_' + Math.random().toString(36).substring(2, 9) + '_' + Date.now().toString(36);
    localStorage.setItem(STORAGE_KEYS.DEVICE_ID, id);
  }
  state.myDeviceId = id;
}

// URLパラメータからセッション指定を取得（?session=ID）
function parseAppUrlParams() {
  const urlParams = new URLSearchParams(window.location.search);
  const requestedSession = urlParams.get('session');
  if (requestedSession) {
    state.isSessionLockedMode = true;
    state.lockedSessionId = requestedSession;
    state.currentSessionId = requestedSession;
  }
}

function updateSessionLockedBadge() {
  const badge = document.getElementById('session-locked-badge');
  if (!badge) return;
  if (state.isSessionLockedMode) {
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

// セッションの編集ロックをチェック（他端末が直近5分以内に編集していたら警告モーダルを表示）
function checkSessionEditorLock(session) {
  if (!session || !session.activeEditor) return true;
  const editor = session.activeEditor;
  if (!editor.deviceId || editor.deviceId === state.myDeviceId) return true;

  const LOCK_TIMEOUT_MS = 5 * 60 * 1000; // 5分間
  const now = Date.now();
  const lastActive = new Date(editor.timestamp || 0).getTime();
  if (now - lastActive < LOCK_TIMEOUT_MS) {
    showConflictWarningModal(editor.deviceId, editor.timestamp);
    return false;
  }
  return true;
}

function claimSessionEditorLock(session) {
  if (!session) return;
  session.activeEditor = {
    deviceId: state.myDeviceId,
    timestamp: new Date().toISOString()
  };
  saveData();
}

function showConflictWarningModal(editorDeviceId, timestamp) {
  const modal = document.getElementById('conflict-warning-modal');
  if (!modal) return;
  const info = document.getElementById('conflict-editor-info');
  const time = document.getElementById('conflict-time-info');
  const viewerBtn = document.getElementById('conflict-go-viewer-btn');
  if (info) info.textContent = editorDeviceId.substring(0, 10) + '...';
  if (time) time.textContent = new Date(timestamp).toLocaleTimeString();
  if (viewerBtn && state.currentSessionId) {
    viewerBtn.href = `./view.html?session=${state.currentSessionId}`;
  }
  modal.classList.remove('hidden');
  lucide.createIcons();
}

function takeoverEditingLock() {
  const currentSession = getCurrentSession();
  if (currentSession) {
    claimSessionEditorLock(currentSession);
    syncSingleSession(currentSession);
    showToast('この卓の入力権を引き継ぎました', 'success');
  }
  const modal = document.getElementById('conflict-warning-modal');
  if (modal) modal.classList.add('hidden');
}

// ============================================================================
// Header Menu & Share Modal (QRコード・URL共有)
// ============================================================================
function toggleHeaderMenu(e) {
  if (e) e.stopPropagation();
  const menu = document.getElementById('header-more-menu');
  if (menu) {
    menu.classList.toggle('hidden');
    if (!menu.classList.contains('hidden') && typeof lucide !== 'undefined') {
      lucide.createIcons();
    }
  }
}

function closeHeaderMenu() {
  const menu = document.getElementById('header-more-menu');
  if (menu) {
    menu.classList.add('hidden');
  }
}

document.addEventListener('click', (e) => {
  const menu = document.getElementById('header-more-menu');
  const btn = document.getElementById('header-more-btn');
  if (menu && !menu.classList.contains('hidden')) {
    if (!btn || !btn.contains(e.target)) {
      if (!menu.contains(e.target)) {
        menu.classList.add('hidden');
      }
    }
  }

  const locMenu = document.getElementById('stats-location-dropdown-menu');
  const locWrapper = document.getElementById('stats-location-dropdown-wrapper');
  if (locMenu && !locMenu.classList.contains('hidden')) {
    if (locWrapper && !locWrapper.contains(e.target)) {
      locMenu.classList.add('hidden');
    }
  }
});

function getBaseAppUrl() {
  let path = window.location.pathname;
  path = path.replace(/(index|view)\.html.*$/, '');
  if (!path.endsWith('/')) path += '/';
  return window.location.origin + path;
}

let shareModalState = {
  activeTab: 'viewer' // 'viewer' or 'input'
};

function openShareModal() {
  const modal = document.getElementById('share-modal');
  if (!modal) return;

  modal.classList.remove('hidden');
  switchShareTab('viewer');
  lucide.createIcons();
}

function closeShareModal() {
  const modal = document.getElementById('share-modal');
  if (modal) modal.classList.add('hidden');
}

function switchShareTab(tab) {
  shareModalState.activeTab = tab;
  const currentId = state.currentSessionId || '';
  const baseUrl = getBaseAppUrl();

  const viewerBtn = document.getElementById('share-tab-viewer-btn');
  const inputBtn = document.getElementById('share-tab-input-btn');
  const qrTitle = document.getElementById('share-qr-title');
  const qrDesc = document.getElementById('share-qr-desc');
  const urlInput = document.getElementById('share-active-url-input');

  let targetUrl = '';
  if (tab === 'viewer') {
    targetUrl = `${baseUrl}view.html?session=${currentId}`;
    if (viewerBtn) {
      viewerBtn.className = 'flex-1 py-1.5 text-xs font-bold rounded-lg transition flex items-center justify-center gap-1.5 bg-brand-600 text-white shadow-sm';
    }
    if (inputBtn) {
      inputBtn.className = 'flex-1 py-1.5 text-xs font-bold rounded-lg transition flex items-center justify-center gap-1.5 text-slate-400 hover:text-slate-200';
    }
    if (qrTitle) qrTitle.textContent = '参加者用 閲覧QRコード';
    if (qrDesc) qrDesc.textContent = 'スマホのカメラをかざすと、リアルタイム速報画面が開きます';
  } else {
    targetUrl = `${baseUrl}index.html?session=${currentId}`;
    if (viewerBtn) {
      viewerBtn.className = 'flex-1 py-1.5 text-xs font-bold rounded-lg transition flex items-center justify-center gap-1.5 text-slate-400 hover:text-slate-200';
    }
    if (inputBtn) {
      inputBtn.className = 'flex-1 py-1.5 text-xs font-bold rounded-lg transition flex items-center justify-center gap-1.5 bg-amber-600 text-white shadow-sm';
    }
    if (qrTitle) qrTitle.textContent = '記録係用 入力QRコード';
    if (qrDesc) qrDesc.textContent = 'この端末で開くと、この卓に固定されてスコアを入力できます';
  }

  if (urlInput) urlInput.value = targetUrl;
  renderQrCode(targetUrl);
  lucide.createIcons();
}

function renderQrCode(url) {
  const container = document.getElementById('share-qrcode-container');
  if (!container) return;

  container.innerHTML = '';

  if (typeof QRCode !== 'undefined') {
    try {
      new QRCode(container, {
        text: url,
        width: 160,
        height: 160,
        colorDark: '#0f172a',
        colorLight: '#ffffff',
        correctLevel: QRCode.CorrectLevel.M
      });
      return;
    } catch (err) {
      console.warn('QRCode generation failed, falling back to API image:', err);
    }
  }

  // Fallback image using online QR service
  const img = document.createElement('img');
  img.src = `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(url)}`;
  img.alt = 'QR Code';
  img.className = 'w-40 h-40 rounded-lg';
  container.appendChild(img);
}

function copyCurrentShareUrl() {
  const input = document.getElementById('share-active-url-input');
  if (!input) return;
  input.select();
  navigator.clipboard.writeText(input.value).then(() => {
    showToast('URLをクリップボードにコピーしました', 'success');
  }).catch(() => {
    document.execCommand('copy');
    showToast('URLをコピーしました', 'success');
  });
}

async function triggerNativeShare() {
  const input = document.getElementById('share-active-url-input');
  if (!input) return;
  const url = input.value;
  const session = getCurrentSession();
  const sessionName = session ? `${session.location || '卓'} (${session.date || ''})` : '対局';
  const isViewer = shareModalState.activeTab === 'viewer';

  const shareData = {
    title: isViewer ? `【速報】${sessionName} スコア` : `【入力】${sessionName}`,
    text: isViewer ? `${sessionName} のリアルタイム対局結果・速報です` : `${sessionName} のスコア入力画面です`,
    url: url
  };

  if (navigator.share) {
    try {
      await navigator.share(shareData);
      showToast('共有しました', 'success');
    } catch (err) {
      if (err.name !== 'AbortError') {
        copyCurrentShareUrl();
      }
    }
  } else {
    // Fallback: copy to clipboard
    copyCurrentShareUrl();
  }
}

// ============================================================================
// Supabase Cloud Database Integration (Granular Sync & Realtime)
// ============================================================================
const SUPABASE_CONFIG = {
  url: 'https://tylydgydwvnuhleyyyyg.supabase.co',
  anonKey: 'sb_publishable_qdkKE_ECqK7bzqqHMEKB9Q_3K774vyQ'
};

let supabaseClient = null;
let realtimeChannel = null;

// Track local modifications to prevent self-echo re-renders
const myRecentUpdateTimestamps = {};

function markSelfUpdate(entityId) {
  myRecentUpdateTimestamps[entityId] = Date.now();
}

function isMyRecentUpdate(entityId) {
  const lastTime = myRecentUpdateTimestamps[entityId];
  if (!lastTime) return false;
  return (Date.now() - lastTime) < 2000; // 2秒以内は自分の更新
}

function initSupabase() {
  if (window.supabase) {
    try {
      supabaseClient = window.supabase.createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.anonKey);
      console.log('Supabase client initialized successfully');
      setupRealtimeSubscription();
      // On startup, pull latest cloud data
      pullLatestDataFromCloud(false);
    } catch (err) {
      console.error('Supabase initialization failed:', err);
      updateCloudSyncUI('offline', '初期化エラー');
    }
  } else {
    console.warn('Supabase SDK not loaded yet');
    updateCloudSyncUI('offline', 'SDK未読込');
  }
}

function updateCloudSyncUI(status, message) {
  const dot = document.getElementById('cloud-sync-dot');
  const label = document.getElementById('cloud-sync-label');
  const icon = document.getElementById('cloud-sync-icon');
  const badge = document.getElementById('data-cloud-status-badge');

  if (!dot || !label) return;

  if (status === 'syncing') {
    dot.className = 'w-2 h-2 rounded-full bg-amber-400 animate-pulse';
    label.textContent = '同期中...';
    if (icon) icon.classList.add('animate-spin');
    if (badge) {
      badge.textContent = '同期中...';
      badge.className = 'text-[11px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/30 font-medium';
    }
  } else if (status === 'synced') {
    dot.className = 'w-2 h-2 rounded-full bg-emerald-400';
    label.textContent = 'クラウド同期済';
    if (icon) icon.classList.remove('animate-spin');
    if (badge) {
      badge.textContent = '接続・同期完了';
      badge.className = 'text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-medium';
    }
  } else if (status === 'offline' || status === 'error') {
    dot.className = 'w-2 h-2 rounded-full bg-rose-400';
    label.textContent = '同期停止';
    if (icon) icon.classList.remove('animate-spin');
    if (badge) {
      badge.textContent = message || '接続エラー';
      badge.className = 'text-[11px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/30 font-medium';
    }
  }
}

// ----------------------------------------------------------------------------
// レコード単位の差分同期関数（Granular Sync Functions）
// ----------------------------------------------------------------------------

// 1. Matches: 単一対局のみ UPSERT
async function syncSingleMatch(match) {
  if (!supabaseClient || !match) return;
  updateCloudSyncUI('syncing');
  markSelfUpdate(match.id);

  try {
    const normalizedRecords = (match.records || []).map((r, idx) => ({
      ...r,
      score: (r.score !== undefined && r.score !== null && r.score !== '') ? (parseFloat(r.score) || 0) : 0,
      rank: match.isChipSettlement ? null : (parseInt(r.rank, 10) || (idx + 1)),
      _inputMode: match.inputMode || 'direct',
      _ruleId: match.ruleId || '',
      _isChipSettlement: !!match.isChipSettlement
    }));

    const payload = {
      id: match.id,
      session_id: match.sessionId,
      round_number: match.roundNumber,
      records: normalizedRecords,
      created_at: match.createdAt || new Date().toISOString()
    };
    const { error } = await supabaseClient.from('matches').upsert([payload], { onConflict: 'id' });
    if (error) throw error;
    updateCloudSyncUI('synced');
  } catch (err) {
    console.error('syncSingleMatch error:', err);
    updateCloudSyncUI('error', '対局保存エラー');
  }
}

// Matches: 単一対局の削除
async function syncDeleteMatch(matchId) {
  if (!supabaseClient || !matchId) return;
  updateCloudSyncUI('syncing');
  markSelfUpdate(matchId);

  try {
    const { error } = await supabaseClient.from('matches').delete().eq('id', matchId);
    if (error) throw error;
    updateCloudSyncUI('synced');
  } catch (err) {
    console.error('syncDeleteMatch error:', err);
    updateCloudSyncUI('error', '対局削除エラー');
  }
}

// Matches: 入力中のデバウンス同期（打鍵ごとにDBを叩きすぎないよう500ms待つ）
const matchSyncTimers = {};
function debounceSyncMatch(match) {
  if (!match) return;
  updateCloudSyncUI('syncing');
  if (matchSyncTimers[match.id]) {
    clearTimeout(matchSyncTimers[match.id]);
  }
  matchSyncTimers[match.id] = setTimeout(() => {
    syncSingleMatch(match);
    delete matchSyncTimers[match.id];
  }, 500);
}

// 2. Sessions: 単一セッションのみ UPSERT
async function syncSingleSession(session) {
  if (!supabaseClient || !session) return;
  updateCloudSyncUI('syncing');
  markSelfUpdate(session.id);

  try {
    const sPayload = {
      id: session.id,
      date: session.date,
      location: session.location || '',
      memo: session.memo || '',
      player_ids: session.playerIds || [],
      table_fee: session.settlement?.tableFee || session.tableFee || 0,
      rate: session.settlement?.rate || session.rate || 100,
      created_at: session.createdAt || new Date().toISOString()
    };
    const { error: sErr } = await supabaseClient.from('sessions').upsert([sPayload], { onConflict: 'id' });
    if (sErr) throw sErr;

    if (session.settlement) {
      const setPayload = {
        id: 'set_' + session.id,
        session_id: session.id,
        details: session.settlement,
        updated_at: new Date().toISOString()
      };
      await supabaseClient.from('settlements').upsert([setPayload], { onConflict: 'id' });
    }
    updateCloudSyncUI('synced');
  } catch (err) {
    console.error('syncSingleSession error:', err);
    updateCloudSyncUI('error', 'セッション保存エラー');
  }
}

// Sessions: 単一セッションおよび関連データの削除
async function syncDeleteSession(sessionId) {
  if (!supabaseClient || !sessionId) return;
  updateCloudSyncUI('syncing');
  markSelfUpdate(sessionId);

  try {
    await supabaseClient.from('matches').delete().eq('session_id', sessionId);
    await supabaseClient.from('settlements').delete().eq('session_id', sessionId);
    await supabaseClient.from('sessions').delete().eq('id', sessionId);
    updateCloudSyncUI('synced');
  } catch (err) {
    console.error('syncDeleteSession error:', err);
    updateCloudSyncUI('error', 'セッション削除エラー');
  }
}

// Sessions: 精算設定変更のデバウンス同期
let sessionSyncTimeout = null;
function debounceSyncSession(session) {
  if (!session) return;
  updateCloudSyncUI('syncing');
  if (sessionSyncTimeout) clearTimeout(sessionSyncTimeout);
  sessionSyncTimeout = setTimeout(() => {
    syncSingleSession(session);
  }, 500);
}

// 3. Players: 単一プレイヤーのみ UPSERT
async function syncSinglePlayer(player) {
  if (!supabaseClient || !player) return;
  updateCloudSyncUI('syncing');
  markSelfUpdate(player.id);

  try {
    const pPayload = {
      id: player.id,
      name: player.name,
      created_at: player.createdAt || new Date().toISOString()
    };
    const { error } = await supabaseClient.from('players').upsert([pPayload], { onConflict: 'id' });
    if (error) throw error;
    updateCloudSyncUI('synced');
  } catch (err) {
    console.error('syncSinglePlayer error:', err);
    updateCloudSyncUI('error', 'プレイヤー保存エラー');
  }
}

// Players: 単一プレイヤー削除
async function syncDeletePlayer(playerId) {
  if (!supabaseClient || !playerId) return;
  updateCloudSyncUI('syncing');
  markSelfUpdate(playerId);

  try {
    const { error } = await supabaseClient.from('players').delete().eq('id', playerId);
    if (error) throw error;
    updateCloudSyncUI('synced');
  } catch (err) {
    console.error('syncDeletePlayer error:', err);
    updateCloudSyncUI('error', 'プレイヤー削除エラー');
  }
}

// ----------------------------------------------------------------------------
// クラウド全体取得（起動時＆手動リフレッシュ用）
// ----------------------------------------------------------------------------
async function pullLatestDataFromCloud(isManual = false) {
  if (!supabaseClient) return;

  if (isManual) {
    showToast('クラウドから最新データを取得しています...', 'info');
  }
  updateCloudSyncUI('syncing');

  try {
    const [pRes, sRes, mRes, setRes] = await Promise.all([
      supabaseClient.from('players').select('*'),
      supabaseClient.from('sessions').select('*'),
      supabaseClient.from('matches').select('*'),
      supabaseClient.from('settlements').select('*')
    ]);

    if (pRes.error || sRes.error || mRes.error || setRes.error) {
      throw pRes.error || sRes.error || mRes.error || setRes.error;
    }

    const cloudPlayers = pRes.data || [];
    const cloudSessions = sRes.data || [];
    const cloudMatches = mRes.data || [];
    const cloudSettlements = setRes.data || [];

    // If cloud is empty and local has existing data, auto migrate local data to cloud
    if (cloudPlayers.length === 0 && cloudSessions.length === 0 && (state.players.length > 0 || state.sessions.length > 0)) {
      console.log('Cloud is empty; migrating initial local data to cloud...');
      await migrateLocalDataToCloud(true);
      return;
    }

    // Populate cloud data into state
    if (cloudPlayers.length > 0 || cloudSessions.length > 0) {
      state.players = cloudPlayers.map(p => ({
        id: p.id,
        name: p.name,
        createdAt: p.created_at
      }));

      const settlementsMap = {};
      cloudSettlements.forEach(st => {
        settlementsMap[st.session_id] = st.details;
      });

      state.sessions = cloudSessions.map(s => ({
        id: s.id,
        date: s.date,
        location: s.location || '',
        memo: s.memo || '',
        playerIds: Array.isArray(s.player_ids) ? s.player_ids : (typeof s.player_ids === 'string' ? JSON.parse(s.player_ids) : []),
        tableFee: parseFloat(s.table_fee) || 0,
        rate: parseFloat(s.rate) || 100,
        createdAt: s.created_at,
        settlement: settlementsMap[s.id] || { rate: parseFloat(s.rate) || 100, tableFee: parseFloat(s.table_fee) || 0, players: {} }
      }));

      // Sort sessions desc
      state.sessions.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));

      const localMatchMap = new Map((state.matches || []).map(lm => [lm.id, lm]));
      state.matches = cloudMatches.map(m => {
        let recs = m.records;
        if (typeof recs === 'string') {
          try { recs = JSON.parse(recs); } catch (e) { recs = []; }
        } else if (!Array.isArray(recs)) {
          recs = [];
        }
        const localMatch = localMatchMap.get(m.id);
        const inferredMode = recs[0]?._inputMode
          || localMatch?.inputMode
          || (recs.some(r => r.rawScore !== undefined && r.rawScore !== '') ? 'raw' : 'direct');
        const inferredRuleId = recs[0]?._ruleId || localMatch?.ruleId || '';
        const inferredChip = !!(recs[0]?._isChipSettlement ?? localMatch?.isChipSettlement);

        return {
          id: m.id,
          sessionId: m.session_id,
          roundNumber: parseInt(m.roundNumber || m.round_number, 10) || 1,
          inputMode: inferredMode,
          ruleId: inferredRuleId,
          isChipSettlement: inferredChip,
          records: recs.map((r, idx) => ({
            ...r,
            score: (r.score !== undefined && r.score !== null && r.score !== '') ? (parseFloat(r.score) || 0) : 0,
            rank: inferredChip ? null : (parseInt(r.rank, 10) || (idx + 1))
          })),
          createdAt: m.created_at
        };
      });

      // Respect session locked mode if set via URL (?session=ID)
      if (state.isSessionLockedMode && state.lockedSessionId) {
        if (state.sessions.some(s => s.id === state.lockedSessionId)) {
          state.currentSessionId = state.lockedSessionId;
        }
      } else if (!state.currentSessionId || !state.sessions.some(s => s.id === state.currentSessionId)) {
        state.currentSessionId = state.sessions[0]?.id || null;
      }

      // Update local storage cache
      localStorage.setItem(STORAGE_KEYS.PLAYERS, JSON.stringify(state.players));
      localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(state.sessions));
      localStorage.setItem(STORAGE_KEYS.MATCHES, JSON.stringify(state.matches));
      if (state.currentSessionId) {
        localStorage.setItem(STORAGE_KEYS.CURRENT_SESSION, state.currentSessionId);
      }

      renderAll();
      updateSessionLockedBadge();
      lucide.createIcons();
      updateCloudSyncUI('synced');
      if (isManual) {
        showToast('クラウドから最新データを反映しました', 'success');
      }
    } else {
      updateCloudSyncUI('synced');
    }
  } catch (err) {
    console.error('Failed to pull from cloud:', err);
    updateCloudSyncUI('error', '取得エラー');
    if (isManual) {
      showToast('クラウドからのデータ取得に失敗しました', 'error');
    }
  }
}

// ----------------------------------------------------------------------------
// クラウド一括アップロード（初回移行やバックアップ時のみ利用）
// ----------------------------------------------------------------------------
let isCloudSyncing = false;
async function pushStateToCloud() {
  if (!supabaseClient || isCloudSyncing) return;
  isCloudSyncing = true;

  try {
    if (state.players.length > 0) {
      const pPayload = state.players.map(p => ({
        id: p.id,
        name: p.name,
        created_at: p.createdAt || new Date().toISOString()
      }));
      await supabaseClient.from('players').upsert(pPayload, { onConflict: 'id' });
    }

    if (state.sessions.length > 0) {
      const sPayload = state.sessions.map(s => ({
        id: s.id,
        date: s.date,
        location: s.location || '',
        memo: s.memo || '',
        player_ids: s.playerIds || [],
        table_fee: s.settlement?.tableFee || s.tableFee || 0,
        rate: s.settlement?.rate || s.rate || 100,
        created_at: s.createdAt || new Date().toISOString()
      }));
      await supabaseClient.from('sessions').upsert(sPayload, { onConflict: 'id' });

      const setPayload = state.sessions
        .filter(s => s.settlement)
        .map(s => ({
          id: 'set_' + s.id,
          session_id: s.id,
          details: s.settlement,
          updated_at: new Date().toISOString()
        }));
      if (setPayload.length > 0) {
        await supabaseClient.from('settlements').upsert(setPayload, { onConflict: 'id' });
      }
    }

    if (state.matches.length > 0) {
      const mPayload = state.matches.map(m => ({
        id: m.id,
        session_id: m.sessionId,
        round_number: m.roundNumber,
        records: (m.records || []).map(r => ({
          ...r,
          score: (r.score !== undefined && r.score !== null && r.score !== '') ? (parseFloat(r.score) || 0) : 0,
          rank: parseInt(r.manualRank || r.rank, 10) || null
        })),
        created_at: m.createdAt || new Date().toISOString()
      }));
      await supabaseClient.from('matches').upsert(mPayload, { onConflict: 'id' });
    }

    updateCloudSyncUI('synced');
  } catch (err) {
    console.error('Failed to sync to cloud:', err);
    updateCloudSyncUI('error', '保存エラー');
  } finally {
    isCloudSyncing = false;
  }
}

async function migrateLocalDataToCloud(isSilent = false) {
  if (!supabaseClient) {
    showToast('Supabaseクライアントが利用できません', 'error');
    return;
  }

  if (!isSilent) {
    if (!confirm('現在の端末に保存されているデータをクラウドデータベースへアップロードしますか？')) {
      return;
    }
  }

  updateCloudSyncUI('syncing');
  if (!isSilent) showToast('クラウドへデータをアップロード中...', 'info');

  try {
    await pushStateToCloud();
    updateCloudSyncUI('synced');
    if (!isSilent) showToast('クラウドへのデータ移行が完了しました！', 'success');

    const resultMsg = document.getElementById('cloud-sync-result-msg');
    if (resultMsg) {
      resultMsg.classList.remove('hidden');
      resultMsg.innerHTML = `<span class="text-emerald-400 font-semibold">✓ クラウドDB同期完了:</span> プレイヤー${state.players.length}名 / セッション${state.sessions.length}件 / 対局${state.matches.length}戦 を反映しました (${new Date().toLocaleTimeString()})`;
    }
  } catch (err) {
    console.error('Migration error:', err);
    updateCloudSyncUI('error', '移行エラー');
    if (!isSilent) showToast('クラウドへの移行中にエラーが発生しました', 'error');
  }
}

function manualCloudSync() {
  pullLatestDataFromCloud(true);
}

// ----------------------------------------------------------------------------
// Realtimeスマート購読（他セッションの更新で自卓の入力フォームを壊さない）
// ----------------------------------------------------------------------------
function setupRealtimeSubscription() {
  if (!supabaseClient) return;

  try {
    realtimeChannel = supabaseClient
      .channel('scoretrack-app-smart-realtime-channel')
      .on('postgres_changes', { event: '*', schema: 'public' }, (payload) => {
        handleRealtimeChange(payload);
      })
      .subscribe();
  } catch (err) {
    console.warn('Realtime subscription skipped or error:', err);
  }
}

function handleRealtimeChange(payload) {
  const { table, eventType, new: newRec, old: oldRec } = payload;
  console.log(`Realtime change [${table}][${eventType}]:`, payload);

  if (table === 'matches') {
    const matchId = newRec?.id || oldRec?.id;
    const matchSessionId = newRec?.session_id || oldRec?.session_id;

    // 自分の直近の更新（2秒以内）であればエコーバックによる再描画を完全に無視
    if (isMyRecentUpdate(matchId)) {
      console.log('Skipping echo-back re-render for self-updated match:', matchId);
      return;
    }

    if (eventType === 'DELETE') {
      state.matches = state.matches.filter(m => m.id !== matchId);
      localStorage.setItem(STORAGE_KEYS.MATCHES, JSON.stringify(state.matches));
      if (matchSessionId === state.currentSessionId) {
        renderSessionView();
      }
      return;
    }

    // INSERT or UPDATE
    const parsedRecs = Array.isArray(newRec.records) ? newRec.records : (typeof newRec.records === 'string' ? JSON.parse(newRec.records) : []);
    const existingMatch = state.matches.find(m => m.id === newRec.id);
    const formattedMatch = {
      id: newRec.id,
      sessionId: newRec.session_id,
      roundNumber: newRec.round_number,
      inputMode: parsedRecs[0]?._inputMode || existingMatch?.inputMode || (parsedRecs.some(r => r.rawScore !== undefined && r.rawScore !== '') ? 'raw' : 'direct'),
      ruleId: parsedRecs[0]?._ruleId || existingMatch?.ruleId || '',
      isChipSettlement: !!(parsedRecs[0]?._isChipSettlement ?? existingMatch?.isChipSettlement),
      records: parsedRecs,
      createdAt: newRec.created_at
    };

    const existingIdx = state.matches.findIndex(m => m.id === formattedMatch.id);
    if (existingIdx >= 0) {
      state.matches[existingIdx] = formattedMatch;
    } else {
      state.matches.unshift(formattedMatch);
    }
    localStorage.setItem(STORAGE_KEYS.MATCHES, JSON.stringify(state.matches));

    // セッション判定
    if (matchSessionId === state.currentSessionId) {
      // 担当中の卓に外部から更新が届いた場合
      renderSessionView();
      showToast(`第${formattedMatch.roundNumber}戦のスコアが更新されました`, 'info');
    } else {
      // 他セッションの更新！現在の対局入力フォームは一切触らず、裏の集計データのみ更新
      console.log(`他卓 (${matchSessionId}) の対局が更新されました。現在の入力画面は安全に保護されました。`);
    }

  } else if (table === 'sessions') {
    if (eventType === 'DELETE') {
      state.sessions = state.sessions.filter(s => s.id !== oldRec.id);
    } else {
      const formattedSession = {
        id: newRec.id,
        date: newRec.date,
        location: newRec.location || '',
        memo: newRec.memo || '',
        playerIds: Array.isArray(newRec.player_ids) ? newRec.player_ids : (typeof newRec.player_ids === 'string' ? JSON.parse(newRec.player_ids) : []),
        tableFee: parseFloat(newRec.table_fee) || 0,
        rate: parseFloat(newRec.rate) || 100,
        createdAt: newRec.created_at
      };
      const existingIdx = state.sessions.findIndex(s => s.id === formattedSession.id);
      if (existingIdx >= 0) {
        state.sessions[existingIdx] = { ...state.sessions[existingIdx], ...formattedSession };
      } else {
        state.sessions.unshift(formattedSession);
      }
    }
    localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(state.sessions));
    renderSessionSelector();

  } else if (table === 'players') {
    if (eventType === 'DELETE') {
      state.players = state.players.filter(p => p.id !== oldRec.id);
    } else {
      const p = { id: newRec.id, name: newRec.name, createdAt: newRec.created_at };
      const idx = state.players.findIndex(x => x.id === p.id);
      if (idx >= 0) state.players[idx] = p;
      else state.players.push(p);
    }
    localStorage.setItem(STORAGE_KEYS.PLAYERS, JSON.stringify(state.players));
  }
}

function initializeDefaultData() {
  const now = new Date();
  const todayStr = getTodayDateString();

  const defaultPlayers = [
    { id: 'p_1', name: 'プレイヤー1', createdAt: now.toISOString() },
    { id: 'p_2', name: 'プレイヤー2', createdAt: now.toISOString() },
    { id: 'p_3', name: 'プレイヤー3', createdAt: now.toISOString() },
    { id: 'p_4', name: 'プレイヤー4', createdAt: now.toISOString() },
  ];

  const defaultSession = {
    id: 's_default_' + Date.now(),
    date: todayStr,
    location: '自宅卓',
    playerIds: ['p_1', 'p_2', 'p_3', 'p_4'],
    createdAt: now.toISOString()
  };

  state.players = defaultPlayers;
  state.sessions = [defaultSession];
  state.currentSessionId = defaultSession.id;
  state.matches = [];
  saveData();
}

// ============================================================================
// Navigation & Tab Switching
// ============================================================================
function switchTab(tabName) {
  state.activeTab = tabName;
  // 精算機能（settlement / settlement-history）は一旦非表示のためタブ切替対象から除外
  const tabs = ['session', 'stats', 'rules', 'players', 'data'];

  tabs.forEach(tab => {
    const content = document.getElementById(`tab-content-${tab}`);
    const deskBtn = document.getElementById(`tab-btn-${tab}`);
    const mobBtn = document.getElementById(`mobile-tab-${tab}`);

    if (tab === tabName) {
      if (content) content.classList.remove('hidden');
      if (deskBtn) {
        deskBtn.className = 'tab-btn px-3.5 py-2 rounded-lg text-sm font-medium transition-all duration-150 flex items-center gap-1.5 bg-brand-500 text-white shadow-sm';
      }
      if (mobBtn) {
        mobBtn.className = 'flex flex-col items-center py-1 px-1.5 rounded-lg text-brand-400';
      }
    } else {
      if (content) content.classList.add('hidden');
      if (deskBtn) {
        deskBtn.className = 'tab-btn px-3.5 py-2 rounded-lg text-sm font-medium transition-all duration-150 flex items-center gap-1.5 text-slate-400 hover:text-slate-200 hover:bg-slate-800/60';
      }
      if (mobBtn) {
        mobBtn.className = 'flex flex-col items-center py-1 px-1.5 rounded-lg text-slate-400';
      }
    }
  });

  if (tabName === 'settlement') {
    renderSettlementView();
  } else if (tabName === 'settlement-history') {
    populateSettlementHistoryLocationFilter();
    renderSettlementHistoryView();
  } else if (tabName === 'stats') {
    populateStatsLocationFilter();
    renderStatsTable();
  } else if (tabName === 'rules') {
    renderScoringRulesView();
  } else if (tabName === 'players') {
    renderPlayersList();
  } else if (tabName === 'session') {
    renderSessionView();
  }

  lucide.createIcons();
}

// ============================================================================
// Render Dispatcher
// ============================================================================
function renderAll() {
  renderSessionSelector();
  renderNextMatchRuleSelect();
  renderSessionView();
  renderScoringRulesView();
  renderSettlementView();
  renderPlayersList();
  populateStatsLocationFilter();
  renderStatsTable();
  lucide.createIcons();
}

// ============================================================================
// Session Management
// ============================================================================
function getCurrentSession() {
  return state.sessions.find(s => s.id === state.currentSessionId) || null;
}

function renderSessionSelector() {
  const selector = document.getElementById('session-selector');
  if (!selector) return;

  selector.innerHTML = '';
  if (state.sessions.length === 0) {
    selector.innerHTML = '<option value="">(セッションがありません)</option>';
    return;
  }

  // Sort sessions descending by date, then createdAt
  const sortedSessions = [...state.sessions].sort((a, b) => {
    if (b.date !== a.date) return b.date.localeCompare(a.date);
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });

  sortedSessions.forEach(session => {
    const opt = document.createElement('option');
    opt.value = session.id;
    const matchCount = state.matches.filter(m => m.sessionId === session.id).length;
    opt.textContent = `${session.date} | ${session.location} (${matchCount}戦)`;
    if (session.id === state.currentSessionId) {
      opt.selected = true;
    }
    selector.appendChild(opt);
  });
}

function onSelectSession(sessionId) {
  if (!sessionId) return;
  state.currentSessionId = sessionId;
  saveData();

  const targetSession = state.sessions.find(s => s.id === sessionId);
  if (targetSession) {
    checkSessionEditorLock(targetSession);
  }

  renderSessionView();
  updateSessionLockedBadge();
  lucide.createIcons();
}

function renderSessionView() {
  const session = getCurrentSession();
  const sessionDateBadge = document.getElementById('session-date-badge');
  const sessionLocBadge = document.getElementById('session-location-badge');
  const sessionMatchBadge = document.getElementById('session-match-count-badge');
  const sessionTitle = document.getElementById('session-title-display');

  updateSessionLockedBadge();

  if (!session) {
    if (sessionDateBadge) sessionDateBadge.textContent = '-';
    if (sessionLocBadge) sessionLocBadge.textContent = '-';
    if (sessionMatchBadge) sessionMatchBadge.textContent = '0戦';
    if (sessionTitle) sessionTitle.textContent = 'セッションを作成してください';
    document.getElementById('sticky-player-cards').innerHTML = '';
    document.getElementById('matches-list-container').innerHTML = '';
    document.getElementById('matches-empty-state').classList.remove('hidden');
    return;
  }

  const currentMatches = state.matches.filter(m => m.sessionId === session.id);
  const normalMatchesCount = currentMatches.filter(m => !m.isChipSettlement).length;
  const chipMatchesCount = currentMatches.filter(m => m.isChipSettlement).length;
  const chipSuffix = chipMatchesCount > 0 ? ` +チップ${chipMatchesCount}` : '';

  sessionDateBadge.textContent = session.date;
  sessionLocBadge.textContent = session.location;
  sessionMatchBadge.textContent = `全${normalMatchesCount}戦${chipSuffix}`;
  sessionTitle.textContent = `${session.location} (${session.date})`;

  document.getElementById('matches-status-pill').textContent = `${normalMatchesCount} 半荘${chipSuffix}`;
  document.getElementById('sticky-rounds-count').textContent = `（全${normalMatchesCount}戦${chipSuffix}）`;

  // Render Seat selects inside drawer
  renderSeatPlayerSelects(session);

  // Render Sticky Header cards
  renderStickySummaryCards(session, currentMatches);

  // Render Matches List
  renderMatchesList(session, currentMatches);
}

let drawerSelectedPlayerIds = [];
let modalSelectedPlayerIds = [];

function renderMultiPlayerSelector({ selectedIds, previewContainerId, listContainerId, countBadgeId, onToggleFnName }) {
  const previewEl = document.getElementById(previewContainerId);
  const listEl = document.getElementById(listContainerId);
  const badgeEl = document.getElementById(countBadgeId);

  const count = selectedIds.length;
  if (badgeEl) {
    if (count === 4) {
      badgeEl.textContent = '4 / 4名 OK';
      badgeEl.className = 'text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-mono font-bold';
    } else {
      badgeEl.textContent = `${count} / 4名`;
      badgeEl.className = 'text-[11px] px-2 py-0.5 rounded-full bg-slate-700 text-slate-300 font-mono';
    }
  }

  // Render 4 selected member preview slots (no seat label at session level)
  if (previewEl) {
    let previewHtml = '';
    for (let i = 0; i < 4; i++) {
      const pid = selectedIds[i];
      const player = pid ? state.players.find(p => p.id === pid) : null;
      if (player) {
        previewHtml += `
          <button
            type="button"
            onclick="${onToggleFnName}('${player.id}')"
            title="タップで解除"
            class="bg-dark-900/90 hover:bg-slate-800 rounded-lg p-1.5 border border-brand-500/40 text-left transition min-w-0 group"
          >
            <div class="flex items-center justify-between gap-1">
              <span class="text-[9px] font-bold text-slate-400">#${i + 1}</span>
              <span class="text-[10px] text-slate-500 group-hover:text-rose-400">×</span>
            </div>
            <div class="text-[11px] font-bold text-white truncate mt-0.5">${escapeHtml(player.name)}</div>
          </button>
        `;
      } else {
        previewHtml += `
          <div class="bg-dark-900/40 rounded-lg p-1.5 border border-dashed border-slate-700/60 min-w-0">
            <div class="text-[9px] font-bold text-slate-500">#${i + 1}</div>
            <div class="text-[11px] text-slate-500 truncate mt-0.5">未選択</div>
          </div>
        `;
      }
    }
    previewEl.innerHTML = previewHtml;
  }

  // Render clickable player list
  if (listEl) {
    if (state.players.length === 0) {
      listEl.innerHTML = '<div class="col-span-full text-center py-4 text-xs text-slate-400">登録済みプレイヤーがいません。「プレイヤー管理」から追加してください。</div>';
      return;
    }

    const isFull = count >= 4;
    listEl.innerHTML = state.players.map(p => {
      const seatIdx = selectedIds.indexOf(p.id);
      const isSelected = seatIdx !== -1;

      if (isSelected) {
        return `
          <button
            type="button"
            onclick="${onToggleFnName}('${p.id}')"
            class="flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl bg-brand-500/20 border border-brand-500/60 text-left transition active:scale-95 min-w-0"
          >
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="w-4 h-4 rounded bg-brand-500 text-white flex items-center justify-center text-[10px] font-black flex-shrink-0">✓</span>
              <span class="text-xs font-bold text-white truncate" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</span>
            </div>
          </button>
        `;
      } else {
        return `
          <button
            type="button"
            onclick="${onToggleFnName}('${p.id}')"
            class="flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl bg-dark-900/80 border border-slate-700/70 ${isFull ? 'opacity-45 hover:opacity-70' : 'hover:border-slate-500 hover:bg-slate-800/80'} text-left transition active:scale-95 min-w-0"
          >
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="w-4 h-4 rounded border border-slate-600 bg-dark-850 flex-shrink-0"></span>
              <span class="text-xs font-medium text-slate-200 truncate" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</span>
            </div>
          </button>
        `;
      }
    }).join('');
  }
}

function renderSeatPlayerSelects(session) {
  drawerSelectedPlayerIds = (session?.playerIds || []).filter(pid => pid && state.players.some(p => p.id === pid)).slice(0, 4);
  renderDrawerPlayerSelector();
}

function renderDrawerPlayerSelector() {
  renderMultiPlayerSelector({
    selectedIds: drawerSelectedPlayerIds,
    previewContainerId: 'drawer-selected-preview',
    listContainerId: 'drawer-player-list',
    countBadgeId: 'drawer-player-count-badge',
    onToggleFnName: 'toggleDrawerPlayer'
  });
}

function toggleDrawerPlayer(playerId) {
  const idx = drawerSelectedPlayerIds.indexOf(playerId);
  if (idx !== -1) {
    drawerSelectedPlayerIds.splice(idx, 1);
  } else {
    if (drawerSelectedPlayerIds.length >= 4) {
      showToast('参加プレイヤーは4名まで選択できます（先に選択中のプレイヤーを解除してください）', 'warning');
      return;
    }
    drawerSelectedPlayerIds.push(playerId);
  }
  renderDrawerPlayerSelector();
}

function clearDrawerPlayerSelection() {
  drawerSelectedPlayerIds = [];
  renderDrawerPlayerSelector();
}

function remapSessionMatchPlayers(session, oldPlayerIds, newPlayerIds) {
  if (!session) return 0;
  const sessionMatches = state.matches.filter(m => m.sessionId === session.id);
  if (sessionMatches.length === 0) return 0;

  const oldClean = (oldPlayerIds || []).filter(Boolean);
  const newClean = (newPlayerIds || []).filter(Boolean);
  const newSet = new Set(newClean);
  const oldSet = new Set(oldClean);

  // 差分ベースでマッピング（共通メンバーのスコアは絶対にズラさない）
  const removedIds = oldClean.filter(id => !newSet.has(id));
  const addedIds = newClean.filter(id => !oldSet.has(id));
  if (removedIds.length === 0 || addedIds.length === 0) return 0;

  const replaceMap = new Map();
  const pairsText = [];
  const pairCount = Math.min(removedIds.length, addedIds.length);
  for (let i = 0; i < pairCount; i++) {
    const oldId = removedIds[i];
    const newId = addedIds[i];
    replaceMap.set(oldId, newId);
    const oldName = state.players.find(p => p.id === oldId)?.name || '不明';
    const newName = state.players.find(p => p.id === newId)?.name || '不明';
    pairsText.push(`「${oldName}」→「${newName}」`);
  }

  if (replaceMap.size === 0) return 0;

  const msg = `すでに記録済みの ${sessionMatches.length} 件の対局データについても、\nメンバー変更（${pairsText.join('、')}）を反映してDBを更新しますか？`;
  if (!confirm(msg)) {
    return 0;
  }

  let updatedMatchCount = 0;
  sessionMatches.forEach(match => {
    let changed = false;
    (match.records || []).forEach(rec => {
      if (replaceMap.has(rec.playerId)) {
        rec.playerId = replaceMap.get(rec.playerId);
        changed = true;
      }
    });
    if (changed) {
      updatedMatchCount++;
      syncSingleMatch(match);
    }
  });

  return updatedMatchCount;
}

function applyDrawerPlayerSelection() {
  const session = getCurrentSession();
  if (!session) return;

  if (drawerSelectedPlayerIds.length < 4) {
    showToast(`現在${drawerSelectedPlayerIds.length}名です。4名選択してください`, 'warning');
    return;
  }

  const oldPlayerIds = [...(session.playerIds || [])];
  const newPlayerIds = [0, 1, 2, 3].map(i => drawerSelectedPlayerIds[i] || '');
  session.playerIds = newPlayerIds;

  const updatedMatches = remapSessionMatchPlayers(session, oldPlayerIds, newPlayerIds);

  claimSessionEditorLock(session);
  saveData();
  syncSingleSession(session);
  renderSessionView();
  renderStatsTable();
  lucide.createIcons();

  const drawer = document.getElementById('player-select-drawer');
  if (drawer) drawer.classList.add('hidden');

  if (updatedMatches > 0) {
    showToast(`参加プレイヤーと記録済み${updatedMatches}件のDBデータを更新しました`, 'success');
  } else {
    showToast('参加プレイヤー（4名）を更新しました', 'success');
  }
}

function togglePlayerSelectSection() {
  const drawer = document.getElementById('player-select-drawer');
  if (drawer) {
    const willOpen = drawer.classList.contains('hidden');
    drawer.classList.toggle('hidden');
    if (willOpen) {
      const session = getCurrentSession();
      renderSeatPlayerSelects(session);
      lucide.createIcons();
    }
  }
}

// ============================================================================
// Sticky Header Live Summary
// ============================================================================
function renderStickySummaryCards(session, currentMatches) {
  const container = document.getElementById('sticky-player-cards');
  if (!container) return;

  container.innerHTML = '';
  const playerIds = session.playerIds || ['', '', '', ''];

  playerIds.forEach((pid, idx) => {
    const player = state.players.find(p => p.id === pid);
    const playerName = player ? player.name : `プレイヤー${idx + 1}(未設定)`;

    // Calculate sum of scores and average rank in this session
    let totalScore = 0;
    let rankSum = 0;
    let matchCount = 0;

    currentMatches.forEach(m => {
      const record = m.records.find(r => r.playerId === pid);
      if (record && record.score !== null && record.score !== undefined && record.score !== '') {
        const val = parseFloat(record.score);
        if (!isNaN(val)) {
          totalScore += val;
          if (!m.isChipSettlement) {
            rankSum += parseInt(record.rank || 0, 10);
            matchCount++;
          }
        }
      }
    });

    // Round totalScore to 1 decimal place
    totalScore = Math.round(totalScore * 10) / 10;
    const avgRank = matchCount > 0 ? (rankSum / matchCount).toFixed(2) : '-';

    const card = document.createElement('div');
    card.className = 'bg-dark-900/90 rounded-lg sm:rounded-xl p-1.5 sm:p-2.5 border border-slate-700/60 shadow flex flex-col justify-between min-w-0';

    const scoreColor = totalScore > 0 ? 'text-emerald-400 font-bold' : totalScore < 0 ? 'text-rose-400 font-bold' : 'text-slate-300';
    const scoreSign = totalScore > 0 ? '+' : '';

    card.innerHTML = `
      <div class="flex items-center gap-1 mb-0.5 min-w-0">
        <span class="text-[11px] sm:text-xs font-semibold text-slate-200 truncate" title="${escapeHtml(playerName)}">${escapeHtml(playerName)}</span>
      </div>
      <div class="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0 sm:gap-1 mt-0.5">
        <div class="text-xs sm:text-base font-mono-score ${scoreColor} leading-tight">
          ${scoreSign}${totalScore.toFixed(1)}
        </div>
        <div class="text-[9px] sm:text-xs text-slate-400 leading-tight">
          平:<span class="font-mono-score text-slate-200 font-semibold">${avgRank}</span><span class="text-[9px] sm:text-[10px]">位</span>
        </div>
      </div>
    `;

    container.appendChild(card);
  });
}

// ============================================================================
// Matches Input & Validation
// ============================================================================
function renderMatchesList(session, currentMatches) {
  const container = document.getElementById('matches-list-container');
  const emptyState = document.getElementById('matches-empty-state');
  if (!container) return;

  container.innerHTML = '';
  if (currentMatches.length === 0) {
    if (emptyState) emptyState.classList.remove('hidden');
    return;
  }
  if (emptyState) emptyState.classList.add('hidden');

  // Sort matches: newest at the top (chip settlements by createdAt/order, normal matches by roundNumber desc)
  const sortedMatches = [...currentMatches].sort((a, b) => {
    const tA = new Date(a.createdAt || 0).getTime();
    const tB = new Date(b.createdAt || 0).getTime();
    if (tB !== tA) return tB - tA;
    return (b.roundNumber || 0) - (a.roundNumber || 0);
  });

  sortedMatches.forEach((match, matchIndex) => {
    const card = createMatchCardElement(match, session);
    container.appendChild(card);
  });
}

function getRecordSeat(record, fallbackIdx = 0) {
  const s = parseInt(record?.seat, 10);
  return (!isNaN(s) && s >= 0 && s <= 3) ? s : fallbackIdx;
}

function handleMatchSeatChange(matchId, playerIdentifier, newSeatStr) {
  const match = state.matches.find(m => m.id === matchId);
  if (!match) return;

  const newSeat = parseInt(newSeatStr, 10);
  if (isNaN(newSeat) || newSeat < 0 || newSeat > 3) return;

  const session = getCurrentSession();
  if (session) claimSessionEditorLock(session);

  // Ensure all records have valid initial seat indices before swapping
  match.records.forEach((r, idx) => {
    if (r.seat === undefined || r.seat === null || isNaN(parseInt(r.seat, 10))) {
      r.seat = idx;
    }
  });

  let targetIdx = match.records.findIndex(r => r.playerId === playerIdentifier);
  if (targetIdx === -1 && !isNaN(parseInt(playerIdentifier, 10))) {
    targetIdx = parseInt(playerIdentifier, 10);
  }
  const targetRecord = match.records[targetIdx];
  if (!targetRecord) return;

  const oldSeat = getRecordSeat(targetRecord, targetIdx);
  if (oldSeat === newSeat) return;

  // Swap seat with whoever currently holds newSeat so 東/南/西/北 never collide
  const otherRecord = match.records.find((r, idx) => idx !== targetIdx && getRecordSeat(r, idx) === newSeat);
  if (otherRecord) {
    otherRecord.seat = oldSeat;
  }
  targetRecord.seat = newSeat;

  // Re-evaluate ranks & uma (tie-breaker uses seat order: 東 < 南 < 西 < 北)
  if (match.inputMode === 'raw') {
    calculateMatchFromRawScores(match);
  } else {
    recalculateRanksForMatch(match);
  }

  saveData();
  debounceSyncMatch(match);
  renderSessionView();
  lucide.createIcons();
}

function createMatchCardElement(match, session) {
  const isChip = !!match.isChipSettlement;
  const isRawMode = match.inputMode === 'raw';
  const rule = getScoringRuleById(match.ruleId);

  const card = document.createElement('div');
  card.id = `match-card-${match.id}`;
  card.className = isChip
    ? 'bg-dark-800/95 border border-cyan-500/50 rounded-xl sm:rounded-2xl p-2 sm:p-3.5 shadow-md transition space-y-2'
    : 'bg-dark-800/95 border border-slate-700/80 rounded-xl sm:rounded-2xl p-2 sm:p-3.5 shadow-md transition space-y-2';

  // Validation pill container
  const validationPillContainer = `
    <div id="validation-pill-${match.id}" class="inline-flex items-center">
      ${getMatchValidationPillHtml(match)}
    </div>
  `;

  // Rule selector options (shown in raw mode or chip settlement mode)
  const ruleOptionsHtml = state.scoringRules.map(r => {
    const label = r.isDefault ? `★ ${r.name}` : r.name;
    return `<option value="${r.id}" ${r.id === rule.id ? 'selected' : ''}>${escapeHtml(label)}</option>`;
  }).join('');

  // Header of match card (normal matches do not show chip settlement checkbox)
  let html = `
    <div class="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-700/60 pb-1.5 sm:pb-2">
      <div class="flex items-center gap-1.5 sm:gap-2 flex-wrap">
        ${isChip ? `
          <span class="w-5 h-5 sm:w-6 sm:h-6 rounded-md sm:rounded-lg bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-300">
            <i data-lucide="coins" class="w-3.5 h-3.5"></i>
          </span>
          <h4 class="text-xs sm:text-sm font-bold text-cyan-300">チップ精算</h4>
        ` : `
          <span class="w-5 h-5 sm:w-6 sm:h-6 rounded-md sm:rounded-lg bg-slate-700 flex items-center justify-center text-[11px] sm:text-xs font-bold text-white">
            ${match.roundNumber}
          </span>
          <h4 class="text-xs sm:text-sm font-bold text-white">第${match.roundNumber}戦</h4>
        `}
        ${validationPillContainer}
      </div>
      <div class="flex items-center gap-1.5 ml-auto">
        ${!isChip ? `
          <!-- Input Mode Toggle: 素点計算 / 直接pt -->
          <div class="inline-flex rounded-lg bg-dark-900 p-0.5 border border-slate-700/80 text-[10px] sm:text-[11px] font-bold">
            <button type="button" onclick="toggleMatchInputMode('${match.id}', 'raw')" class="px-1.5 sm:px-2 py-0.5 rounded-md transition ${isRawMode ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'}">素点</button>
            <button type="button" onclick="toggleMatchInputMode('${match.id}', 'direct')" class="px-1.5 sm:px-2 py-0.5 rounded-md transition ${!isRawMode ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'}">直接pt</button>
          </div>
        ` : ''}
        ${(isRawMode || isChip) ? `
          <select
            onchange="changeMatchRule('${match.id}', this.value)"
            title="このパネルに適用する点数計算パターン"
            class="bg-dark-900 border border-slate-700 text-slate-200 text-[10px] sm:text-xs rounded-lg px-1.5 py-1 max-w-[125px] sm:max-w-[170px] focus:border-brand-500 focus:outline-none cursor-pointer"
          >
            ${ruleOptionsHtml}
          </select>
        ` : ''}
        <button onclick="deleteMatch('${match.id}')" title="この記録を削除" class="p-1 sm:p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition">
          <i data-lucide="trash-2" class="w-3.5 h-3.5 sm:w-4 sm:h-4"></i>
        </button>
      </div>
    </div>
  `;

  // Grid for 4 players (4 columns horizontally on all screens)
  html += `<div class="grid grid-cols-4 gap-1.5 sm:gap-2.5 pt-0.5">`;

  const sessionPlayers = session.playerIds || [];
  const { isZero } = calculateMatchScoreSum(match);
  const rawPlaceholder = (rule.inputUnit === 100) ? String(Math.round((rule.startingPoints || 25000) / 100)) : String(rule.startingPoints || 25000);
  const showBonusRow = !isChip && isRawMode && (rule.tobiEnabled || rule.yakitoriEnabled);
  const startingChips = rule.startingChips ?? 20;
  const chipPtsPerUnit = rule.chipPoints ?? 2;

  for (let colIdx = 0; colIdx < 4; colIdx++) {
    const sessionPlayerId = sessionPlayers[colIdx] || '';

    // Find record for this player (if not found, fall back to colIdx and display that record's actual player so UI always matches DB)
    let record = match.records.find(r => r.playerId === sessionPlayerId);
    if (!record) {
      record = match.records[colIdx] || { playerId: sessionPlayerId, seat: colIdx, score: '', rawScore: '', chips: '', rank: colIdx + 1, manualRank: false, isYakitori: false, tobiRole: '' };
    }

    const actualPlayerId = record.playerId || sessionPlayerId;
    const player = state.players.find(p => p.id === actualPlayerId);
    const playerName = player ? player.name : `プレイヤー${colIdx + 1}(未設定)`;
    const key = actualPlayerId || colIdx;

    const currentScore = record.score !== null && record.score !== undefined ? record.score : '';
    const currentChips = record.chips !== null && record.chips !== undefined ? record.chips : '';

    // ------------------------------------------------------------------------
    // CHIP SETTLEMENT PANEL (チップ精算専用パネル)
    // ------------------------------------------------------------------------
    if (isChip) {
      const chipNum = parseFloat(currentChips);
      const hasChip = currentChips !== '' && !isNaN(chipNum);
      const chipDiff = hasChip ? Math.round((chipNum - startingChips) * 10) / 10 : 0;
      const chipDiffText = !hasChip ? '' : `${chipDiff > 0 ? '+' : ''}${chipDiff}枚`;
      const chipDiffColor = chipDiff > 0 ? 'text-cyan-400' : chipDiff < 0 ? 'text-rose-400' : 'text-slate-400';

      const scoreNum = parseFloat(currentScore);
      const hasCalc = currentScore !== '' && !isNaN(scoreNum);
      const ptColor = !hasCalc ? 'text-slate-500' : scoreNum > 0 ? 'text-emerald-400' : scoreNum < 0 ? 'text-rose-400' : 'text-slate-300';
      const ptText = !hasCalc ? '-' : `${scoreNum > 0 ? '+' : ''}${scoreNum.toFixed(1)}`;

      html += `
        <div class="bg-dark-900/90 rounded-lg sm:rounded-xl p-1.5 sm:p-2.5 border-l-2 sm:border-l-4 border-l-cyan-400 border border-slate-700/60 space-y-1 sm:space-y-1.5 min-w-0">
          <!-- Player Name -->
          <div class="flex items-center justify-between gap-1 min-w-0">
            <span class="text-[11px] sm:text-xs font-semibold text-slate-200 truncate" title="${escapeHtml(playerName)}">${escapeHtml(playerName)}</span>
          </div>

          <!-- Chip Delta & Calculated Pt -->
          <div class="flex items-center justify-between gap-1">
            <span id="chip-diff-${match.id}-${key}" class="text-[9px] sm:text-[10px] font-mono font-bold ${chipDiffColor} truncate">${chipDiffText || `持${startingChips}`}</span>
            <span id="calc-score-${match.id}-${key}" class="text-[10px] sm:text-xs font-mono-score font-bold ${ptColor} ml-auto truncate">${ptText}</span>
          </div>

          <!-- Ending Chips Input -->
          <div class="flex items-center gap-1">
            <input
              type="number"
              step="1"
              inputmode="numeric"
              placeholder="${startingChips}"
              value="${currentChips}"
              oninput="handleChipInput('${match.id}', '${key}', this.value)"
              title="終了時の手持ちチップ数（持ち${startingChips}枚 / 1枚=${chipPtsPerUnit}pt）"
              class="w-full min-w-0 bg-dark-850 border border-slate-700/80 focus:border-cyan-400 rounded-md sm:rounded-lg py-1 px-1.5 sm:px-2 text-right text-xs sm:text-base font-mono-score font-bold text-cyan-100 focus:outline-none transition"
            >
            <span class="text-[10px] sm:text-xs text-slate-400 shrink-0">枚</span>
          </div>
        </div>
      `;
      continue;
    }

    // ------------------------------------------------------------------------
    // NORMAL MATCH PANEL (通常対局パネル: チップ入力欄なし)
    // ------------------------------------------------------------------------
    const recordSeat = getRecordSeat(record, colIdx);
    const currentRawScore = record.rawScore !== null && record.rawScore !== undefined ? record.rawScore : '';
    const currentRank = record.rank || (colIdx + 1);
    const rankBadgeClass = getRankBadgeClass(currentRank);

    // Format calculated pt display for raw mode
    let calcPtHtml = '';
    if (isRawMode) {
      const scoreNum = parseFloat(currentScore);
      const hasCalc = currentScore !== '' && !isNaN(scoreNum);
      const ptColor = !hasCalc ? 'text-slate-500' : scoreNum > 0 ? 'text-emerald-400' : scoreNum < 0 ? 'text-rose-400' : 'text-slate-300';
      const ptText = !hasCalc ? '-' : `${scoreNum > 0 ? '+' : ''}${scoreNum.toFixed(1)}`;
      calcPtHtml = `<span id="calc-score-${match.id}-${key}" class="text-[10px] sm:text-xs font-mono-score font-bold ${ptColor} ml-auto truncate">${ptText}</span>`;
    }

    // Bonus toggle buttons (Tobi / Yakitori) for raw mode
    let bonusRowHtml = '';
    if (showBonusRow) {
      const isYaki = !!record.isYakitori;
      const tobiRole = record.tobiRole || '';
      const tobiLabel = tobiRole === 'tobi' ? '飛(-)' : tobiRole === 'tobashi' ? 'トバシ+' : 'トビ';
      const tobiClass = tobiRole === 'tobi'
        ? 'bg-rose-500/25 text-rose-300 border-rose-500/50 font-bold'
        : tobiRole === 'tobashi'
          ? 'bg-emerald-500/25 text-emerald-300 border-emerald-500/50 font-bold'
          : 'bg-dark-850 text-slate-400 border-slate-700/70 hover:text-slate-200';
      const yakiClass = isYaki
        ? 'bg-amber-500/25 text-amber-300 border-amber-500/50 font-bold'
        : 'bg-dark-850 text-slate-400 border-slate-700/70 hover:text-slate-200';

      bonusRowHtml = `
        <div class="flex items-center gap-1 pt-0.5">
          ${rule.yakitoriEnabled ? `
            <button
              type="button"
              onclick="toggleRecordYakitori('${match.id}', '${key}')"
              title="焼き鳥（罰符 -${rule.yakitoriPoints}pt）のON/OFF"
              class="flex-1 text-[9px] sm:text-[10px] py-0.5 px-1 rounded border transition text-center truncate ${yakiClass}"
            >焼鳥</button>
          ` : ''}
          ${rule.tobiEnabled ? `
            <button
              type="button"
              id="tobi-btn-${match.id}-${key}"
              onclick="cycleRecordTobiRole('${match.id}', '${key}')"
              title="トビ賞（素点マイナスで自動トビ / タップで なし → 飛(-) → トバシ(+) 切替）"
              class="flex-1 text-[9px] sm:text-[10px] py-0.5 px-1 rounded border transition text-center truncate ${tobiClass}"
            >${tobiLabel}</button>
          ` : ''}
        </div>
      `;
    }

    html += `
      <div class="bg-dark-900/90 rounded-lg sm:rounded-xl p-1.5 sm:p-2.5 border-l-2 sm:border-l-4 ${SEAT_BORDER_CLASSES[recordSeat]} border border-slate-700/60 space-y-1 sm:space-y-1.5 min-w-0">
        <!-- Per-Match Seat Selector & Player Name -->
        <div class="flex items-center gap-1 min-w-0">
          <select
            onchange="handleMatchSeatChange('${match.id}', '${key}', this.value)"
            title="この対局での席（東=起家・同点時は上家優先）"
            class="appearance-none text-center text-[9px] sm:text-[10px] font-black px-1 py-0.5 rounded bg-slate-800 hover:bg-slate-700 ${SEAT_COLORS[recordSeat]} border border-slate-700/80 cursor-pointer focus:outline-none flex-shrink-0"
          >
            <option value="0" ${recordSeat === 0 ? 'selected' : ''}>東</option>
            <option value="1" ${recordSeat === 1 ? 'selected' : ''}>南</option>
            <option value="2" ${recordSeat === 2 ? 'selected' : ''}>西</option>
            <option value="3" ${recordSeat === 3 ? 'selected' : ''}>北</option>
          </select>
          <span class="text-[11px] sm:text-xs font-semibold text-slate-200 truncate" title="${escapeHtml(playerName)}">${escapeHtml(playerName)}</span>
        </div>

        <!-- Rank Dropdown & Calculated Pt (in raw mode) -->
        <div class="flex items-center gap-1">
          <select
            id="rank-select-${match.id}-${key}"
            onchange="handleRankChange('${match.id}', '${key}', this.value)"
            class="${isRawMode ? 'w-auto' : 'w-full sm:w-auto'} appearance-none text-center text-[10px] sm:text-[11px] font-bold py-0.5 px-1.5 rounded border ${rankBadgeClass} bg-dark-850 cursor-pointer focus:outline-none transition flex-shrink-0"
          >
            <option value="1" ${currentRank == 1 ? 'selected' : ''}>1位</option>
            <option value="2" ${currentRank == 2 ? 'selected' : ''}>2位</option>
            <option value="3" ${currentRank == 3 ? 'selected' : ''}>3位</option>
            <option value="4" ${currentRank == 4 ? 'selected' : ''}>4位</option>
          </select>
          ${calcPtHtml}
        </div>

        <!-- Score Input & Quick +/- Toggle -->
        <div class="flex items-center gap-1">
          <div class="relative flex-1 min-w-0">
            ${isRawMode ? `
              <input
                type="number"
                step="any"
                inputmode="decimal"
                placeholder="${rawPlaceholder}"
                value="${currentRawScore}"
                oninput="handleRawScoreInput('${match.id}', '${key}', this.value)"
                class="w-full bg-dark-850 border border-slate-700 focus:border-brand-500 rounded-md sm:rounded-lg py-1 px-1 sm:px-2 text-right text-xs sm:text-base font-mono-score font-bold text-white focus:outline-none transition"
              >
            ` : `
              <input
                type="number"
                step="any"
                inputmode="decimal"
                placeholder="0"
                value="${currentScore}"
                oninput="handleScoreInput('${match.id}', '${key}', this.value)"
                class="w-full bg-dark-850 border ${!isZero ? 'border-slate-700 focus:border-rose-400' : 'border-slate-700 focus:border-brand-500'} rounded-md sm:rounded-lg py-1 px-1 sm:px-2 text-right text-xs sm:text-base font-mono-score font-bold text-white focus:outline-none transition"
              >
            `}
          </div>
          <button
            type="button"
            onclick="${isRawMode ? `toggleRawScoreSign('${match.id}', '${key}')` : `toggleScoreSign('${match.id}', '${key}')`}"
            title="正負（+/-）を切り替え"
            class="px-1.5 sm:px-2 py-1 rounded-md sm:rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-mono text-[11px] sm:text-xs font-bold transition flex-shrink-0"
          >
            ±
          </button>
        </div>
        ${bonusRowHtml}
      </div>
    `;
  }

  html += `</div>`;
  card.innerHTML = html;
  return card;
}

function calculateMatchScoreSum(match) {
  let sum = 0;
  let hasInputs = false;

  match.records.forEach(r => {
    if (r.score !== null && r.score !== undefined && r.score !== '') {
      const val = parseFloat(r.score);
      if (!isNaN(val)) {
        sum += val;
        hasInputs = true;
      }
    }
  });

  // Precision fix for floating point
  sum = Math.round(sum * 100) / 100;
  const isZero = Math.abs(sum) < 0.0001;
  return { sum, isZero, hasInputs };
}

function addNewMatch() {
  const session = getCurrentSession();
  if (!session) {
    showToast('先にセッションを作成してください', 'warning');
    return;
  }

  // Verify that 4 players exist in the session
  const playerIds = session.playerIds || [];
  if (playerIds.filter(Boolean).length < 4) {
    togglePlayerSelectSection();
    showToast('席順に4名のプレイヤーを割り当ててください', 'warning');
    return;
  }

  claimSessionEditorLock(session);

  const currentMatches = state.matches.filter(m => m.sessionId === session.id && !m.isChipSettlement);
  const nextRoundNumber = currentMatches.length + 1;
  const nextRuleSel = document.getElementById('next-match-rule-select');
  const defaultRule = getDefaultScoringRule();
  const selectedRuleId = (nextRuleSel && nextRuleSel.value) ? nextRuleSel.value : defaultRule.id;

  const newMatch = {
    id: 'm_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
    sessionId: session.id,
    roundNumber: nextRoundNumber,
    inputMode: 'raw',
    ruleId: selectedRuleId,
    isChipSettlement: false,
    records: playerIds.map((pid, idx) => ({
      playerId: pid,
      seat: idx,
      score: '',
      rawScore: '',
      chips: '',
      rank: idx + 1,
      manualRank: false,
      isYakitori: false,
      tobiRole: ''
    })),
    createdAt: new Date().toISOString()
  };

  state.matches.push(newMatch);
  saveData();
  syncSingleMatch(newMatch);
  renderSessionView();
  lucide.createIcons();

  // Scroll smoothly to the newly created match card
  setTimeout(() => {
    const el = document.getElementById(`match-card-${newMatch.id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const firstInput = el.querySelector('input[type="number"]');
      if (firstInput) firstInput.focus();
    }
  }, 100);

  showToast(`第${nextRoundNumber}戦を追加しました`, 'info');
}

function addNewChipSettlement() {
  const session = getCurrentSession();
  if (!session) {
    showToast('先にセッションを作成してください', 'warning');
    return;
  }

  const playerIds = session.playerIds || [];
  if (playerIds.filter(Boolean).length < 4) {
    togglePlayerSelectSection();
    showToast('参加プレイヤー4名を選択してください', 'warning');
    return;
  }

  claimSessionEditorLock(session);

  const nextRuleSel = document.getElementById('next-match-rule-select');
  const defaultRule = getDefaultScoringRule();
  const selectedRuleId = (nextRuleSel && nextRuleSel.value) ? nextRuleSel.value : defaultRule.id;

  const newChipPanel = {
    id: 'm_chip_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
    sessionId: session.id,
    roundNumber: 0,
    inputMode: 'raw',
    ruleId: selectedRuleId,
    isChipSettlement: true,
    records: playerIds.map((pid, idx) => ({
      playerId: pid,
      seat: idx,
      score: '',
      rawScore: '',
      chips: '',
      rank: null,
      manualRank: false,
      isYakitori: false,
      tobiRole: ''
    })),
    createdAt: new Date().toISOString()
  };

  state.matches.push(newChipPanel);
  saveData();
  syncSingleMatch(newChipPanel);
  renderSessionView();
  lucide.createIcons();

  setTimeout(() => {
    const el = document.getElementById(`match-card-${newChipPanel.id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const firstInput = el.querySelector('input[type="number"]');
      if (firstInput) firstInput.focus();
    }
  }, 100);

  showToast('チップ精算パネルを追加しました', 'info');
}

function deleteMatch(matchId) {
  if (!confirm('この記録を削除してもよろしいですか？')) return;

  const match = state.matches.find(m => m.id === matchId);
  const sessionId = match ? match.sessionId : state.currentSessionId;
  const session = getCurrentSession();
  if (session) claimSessionEditorLock(session);

  state.matches = state.matches.filter(m => m.id !== matchId);

  // Renumber remaining normal rounds in this session (exclude chip settlement panels)
  const sessionMatches = state.matches
    .filter(m => m.sessionId === sessionId && !m.isChipSettlement)
    .sort((a, b) => (new Date(a.createdAt) - new Date(b.createdAt)));

  sessionMatches.forEach((m, idx) => {
    m.roundNumber = idx + 1;
    syncSingleMatch(m);
  });

  saveData();
  syncDeleteMatch(matchId);
  renderSessionView();
  lucide.createIcons();
  showToast('対局を削除しました', 'info');
}

function handleScoreInput(matchId, playerIdentifier, value) {
  const match = state.matches.find(m => m.id === matchId);
  if (!match) return;

  const session = getCurrentSession();
  if (session) claimSessionEditorLock(session);

  let record = match.records.find(r => r.playerId === playerIdentifier);
  if (!record && !isNaN(parseInt(playerIdentifier, 10))) {
    record = match.records[parseInt(playerIdentifier, 10)];
  }
  if (!record) return;

  record.score = value;

  // Auto-calculate ranks based on scores, unless manually locked
  recalculateRanksForMatch(match);

  saveData();
  debounceSyncMatch(match);

  // Re-render Sticky Summary and this match card (for instant validation reflection)
  const currentMatches = state.matches.filter(m => m.sessionId === session?.id);
  renderStickySummaryCards(session, currentMatches);

  // Update only validation pill & rank select in current match without breaking input focus
  updateMatchCardUIOnly(match, session);
}

function toggleScoreSign(matchId, playerIdentifier) {
  const match = state.matches.find(m => m.id === matchId);
  if (!match) return;

  const session = getCurrentSession();
  if (session) claimSessionEditorLock(session);

  let record = match.records.find(r => r.playerId === playerIdentifier);
  if (!record && !isNaN(parseInt(playerIdentifier, 10))) {
    record = match.records[parseInt(playerIdentifier, 10)];
  }
  if (!record) return;

  if (record.score === '' || record.score === null || record.score === undefined) {
    record.score = '-';
  } else {
    const val = parseFloat(record.score);
    if (!isNaN(val)) {
      record.score = (-val).toString();
    } else if (record.score.startsWith('-')) {
      record.score = record.score.replace('-', '');
    } else {
      record.score = '-' + record.score;
    }
  }

  recalculateRanksForMatch(match);
  saveData();
  debounceSyncMatch(match);
  renderSessionView();
  lucide.createIcons();
}

function syncAutoTobiFromRawScore(match, record) {
  const rule = getScoringRuleById(match.ruleId);
  if (!rule.tobiEnabled) return;
  const val = parseFloat(record.rawScore);
  if (!isNaN(val) && val < 0) {
    record.tobiRole = 'tobi';
  } else if (record.tobiRole === 'tobi') {
    record.tobiRole = '';
    // Clear orphaned tobashi markers if no player is tobi anymore
    if (!(match.records || []).some(r => r.tobiRole === 'tobi')) {
      (match.records || []).forEach(r => {
        if (r.tobiRole === 'tobashi') r.tobiRole = '';
      });
    }
  }
}

function handleRawScoreInput(matchId, playerIdentifier, value) {
  const match = state.matches.find(m => m.id === matchId);
  if (!match) return;

  const session = getCurrentSession();
  if (session) claimSessionEditorLock(session);

  let record = match.records.find(r => r.playerId === playerIdentifier);
  if (!record && !isNaN(parseInt(playerIdentifier, 10))) {
    record = match.records[parseInt(playerIdentifier, 10)];
  }
  if (!record) return;

  record.rawScore = value;
  syncAutoTobiFromRawScore(match, record);
  calculateMatchFromRawScores(match);

  saveData();
  debounceSyncMatch(match);

  const currentMatches = state.matches.filter(m => m.sessionId === session?.id);
  renderStickySummaryCards(session, currentMatches);
  updateMatchCardUIOnly(match, session);
}

function toggleMatchChipSettlement(matchId, isChecked) {
  const match = state.matches.find(m => m.id === matchId);
  if (!match) return;

  const session = getCurrentSession();
  if (session) claimSessionEditorLock(session);

  match.isChipSettlement = !!isChecked;
  if (!match.ruleId) {
    match.ruleId = getDefaultScoringRule().id;
  }

  if (match.isChipSettlement) {
    calculateChipSettlementMatch(match);
  } else {
    if (match.inputMode === 'raw') {
      calculateMatchFromRawScores(match);
    } else {
      recalculateRanksForMatch(match);
    }
  }

  saveData();
  debounceSyncMatch(match);
  renderSessionView();
  lucide.createIcons();
}

function handleChipInput(matchId, playerIdentifier, value) {
  const match = state.matches.find(m => m.id === matchId);
  if (!match) return;

  const session = getCurrentSession();
  if (session) claimSessionEditorLock(session);

  let record = match.records.find(r => r.playerId === playerIdentifier);
  if (!record && !isNaN(parseInt(playerIdentifier, 10))) {
    record = match.records[parseInt(playerIdentifier, 10)];
  }
  if (!record) return;

  record.chips = value;
  if (match.isChipSettlement) {
    calculateChipSettlementMatch(match);
  }

  saveData();
  debounceSyncMatch(match);

  const currentMatches = state.matches.filter(m => m.sessionId === session?.id);
  renderStickySummaryCards(session, currentMatches);
  updateMatchCardUIOnly(match, session);
}

function toggleRawScoreSign(matchId, playerIdentifier) {
  const match = state.matches.find(m => m.id === matchId);
  if (!match) return;

  const session = getCurrentSession();
  if (session) claimSessionEditorLock(session);

  let record = match.records.find(r => r.playerId === playerIdentifier);
  if (!record && !isNaN(parseInt(playerIdentifier, 10))) {
    record = match.records[parseInt(playerIdentifier, 10)];
  }
  if (!record) return;

  if (record.rawScore === '' || record.rawScore === null || record.rawScore === undefined) {
    record.rawScore = '-';
  } else {
    const val = parseFloat(record.rawScore);
    if (!isNaN(val)) {
      record.rawScore = (-val).toString();
    } else if (String(record.rawScore).startsWith('-')) {
      record.rawScore = String(record.rawScore).replace('-', '');
    } else {
      record.rawScore = '-' + record.rawScore;
    }
  }

  syncAutoTobiFromRawScore(match, record);
  calculateMatchFromRawScores(match);
  saveData();
  debounceSyncMatch(match);
  renderSessionView();
  lucide.createIcons();
}

function toggleMatchInputMode(matchId, mode) {
  const match = state.matches.find(m => m.id === matchId);
  if (!match || match.inputMode === mode) return;

  const session = getCurrentSession();
  if (session) claimSessionEditorLock(session);

  match.inputMode = mode;
  if (mode === 'raw') {
    if (!match.ruleId) {
      match.ruleId = getDefaultScoringRule().id;
    }
    calculateMatchFromRawScores(match);
  }

  saveData();
  debounceSyncMatch(match);
  renderSessionView();
  lucide.createIcons();
}

function changeMatchRule(matchId, ruleId) {
  const match = state.matches.find(m => m.id === matchId);
  if (!match) return;

  const session = getCurrentSession();
  if (session) claimSessionEditorLock(session);

  match.ruleId = ruleId;
  if (match.isChipSettlement) {
    calculateChipSettlementMatch(match);
  } else if (match.inputMode === 'raw') {
    calculateMatchFromRawScores(match);
  }

  saveData();
  debounceSyncMatch(match);
  renderSessionView();
  lucide.createIcons();
}

function toggleRecordYakitori(matchId, playerIdentifier) {
  const match = state.matches.find(m => m.id === matchId);
  if (!match) return;

  const session = getCurrentSession();
  if (session) claimSessionEditorLock(session);

  let record = match.records.find(r => r.playerId === playerIdentifier);
  if (!record && !isNaN(parseInt(playerIdentifier, 10))) {
    record = match.records[parseInt(playerIdentifier, 10)];
  }
  if (!record) return;

  record.isYakitori = !record.isYakitori;
  calculateMatchFromRawScores(match);
  saveData();
  debounceSyncMatch(match);
  renderSessionView();
  lucide.createIcons();
}

function cycleRecordTobiRole(matchId, playerIdentifier) {
  const match = state.matches.find(m => m.id === matchId);
  if (!match) return;

  const session = getCurrentSession();
  if (session) claimSessionEditorLock(session);

  let record = match.records.find(r => r.playerId === playerIdentifier);
  if (!record && !isNaN(parseInt(playerIdentifier, 10))) {
    record = match.records[parseInt(playerIdentifier, 10)];
  }
  if (!record) return;

  // If someone else is already 'tobi', first tap on an empty player jumps straight to 'tobashi' (トバシ+)
  const hasOtherTobi = match.records.some(r => r !== record && r.tobiRole === 'tobi');
  if (!record.tobiRole) {
    record.tobiRole = hasOtherTobi ? 'tobashi' : 'tobi';
  } else if (record.tobiRole === 'tobi') {
    record.tobiRole = 'tobashi';
  } else if (record.tobiRole === 'tobashi') {
    record.tobiRole = '';
  }

  calculateMatchFromRawScores(match);
  saveData();
  debounceSyncMatch(match);
  renderSessionView();
  lucide.createIcons();
}

function handleRankChange(matchId, playerIdentifier, newRank) {
  const match = state.matches.find(m => m.id === matchId);
  if (!match) return;

  const session = getCurrentSession();
  if (session) claimSessionEditorLock(session);

  let record = match.records.find(r => r.playerId === playerIdentifier);
  if (!record && !isNaN(parseInt(playerIdentifier, 10))) {
    record = match.records[parseInt(playerIdentifier, 10)];
  }
  if (!record) return;

  record.rank = parseInt(newRank, 10);
  record.manualRank = true; // flag that user manually overrode rank

  if (match.inputMode === 'raw') {
    calculateMatchFromRawScores(match);
  }

  saveData();
  debounceSyncMatch(match);
  renderSessionView();
  lucide.createIcons();
}

function recalculateRanksForMatch(match) {
  // If user has not set manual rank overrides, sort by scores descending
  const hasManual = match.records.some(r => r.manualRank);
  if (hasManual) return; // Respect manual overrides

  // Check if at least one score is numeric
  const numericRecords = match.records.map((r, originalIdx) => {
    const val = parseFloat(r.score);
    return {
      record: r,
      seatOrder: getRecordSeat(r, originalIdx),
      scoreVal: isNaN(val) ? -999999 : val
    };
  });

  // Sort by score descending; if tied, prioritize upstream seat (東=0 < 南=1 < 西=2 < 北=3)
  numericRecords.sort((a, b) => {
    if (b.scoreVal !== a.scoreVal) {
      return b.scoreVal - a.scoreVal;
    }
    return a.seatOrder - b.seatOrder;
  });

  numericRecords.forEach((item, sortedIdx) => {
    item.record.rank = sortedIdx + 1;
  });
}

function getMatchValidationPillHtml(match) {
  if (match.isChipSettlement) {
    const chipCheck = calculateChipValidation(match);
    if (!chipCheck.hasAnyChip) {
      return `
        <div class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 text-[11px] font-semibold border border-slate-700">
          <span>チップ未入力 (計${chipCheck.expectedChips}枚)</span>
        </div>
      `;
    }
    if (!chipCheck.isChipValid) {
      const cSign = chipCheck.diff > 0 ? '+' : '';
      return `
        <div class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 text-[11px] font-bold border border-rose-500/40 validation-error-glow">
          <i data-lucide="alert-circle" class="w-3 h-3"></i>
          <span>チップ差: ${cSign}${chipCheck.diff}枚</span>
        </div>
      `;
    }
    return `
      <div class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 text-[11px] font-semibold border border-cyan-500/30">
        <i data-lucide="check-circle" class="w-3 h-3"></i>
        <span>チップOK (${chipCheck.expectedChips}枚 / ±0.0)</span>
      </div>
    `;
  }

  if (match.inputMode === 'raw') {
    const rawCheck = calculateRawScoreValidation(match);
    const { sum, isZero } = calculateMatchScoreSum(match);

    if (rawCheck.filledCount === 0) {
      return `
        <div class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 text-[11px] font-semibold border border-slate-700">
          <span>素点未入力 (${rawCheck.expectedTotal.toLocaleString()}点)</span>
        </div>
      `;
    }

    if (!rawCheck.isRawValid) {
      const diffDisplay = rawCheck.unit === 100
        ? (rawCheck.diff / 100).toFixed(0)
        : rawCheck.diff.toLocaleString();
      const diffSign = rawCheck.diff > 0 ? '+' : '';
      return `
        <div class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 text-[11px] font-bold border border-rose-500/40 validation-error-glow">
          <i data-lucide="alert-circle" class="w-3 h-3"></i>
          <span>素点差: ${diffSign}${diffDisplay}${rawCheck.unit === 100 ? ' (×100)' : ''}</span>
        </div>
      `;
    }

    const chipCheck = calculateChipValidation(match);
    if (chipCheck.hasAnyChip && !chipCheck.isChipValid) {
      const cSign = chipCheck.diff > 0 ? '+' : '';
      return `
        <div class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 text-[11px] font-bold border border-cyan-500/40">
          <i data-lucide="alert-circle" class="w-3 h-3"></i>
          <span>チップ差: ${cSign}${chipCheck.diff}枚</span>
        </div>
      `;
    }

    if (!isZero) {
      const hasTobi = (match.records || []).some(r => r.tobiRole === 'tobi');
      const hasTobashi = (match.records || []).some(r => r.tobiRole === 'tobashi');
      const sumStr = (sum > 0 ? '+' : '') + sum.toFixed(1);
      const hint = (hasTobi && !hasTobashi) ? 'トバシ(+)を選択' : `pt合計: ${sumStr}`;
      return `
        <div class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[11px] font-bold border border-amber-500/40">
          <i data-lucide="alert-triangle" class="w-3 h-3"></i>
          <span>${hint}</span>
        </div>
      `;
    }

    return `
      <div class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[11px] font-semibold border border-emerald-500/30">
        <i data-lucide="check-circle" class="w-3 h-3"></i>
        <span>素点OK / ±0.0</span>
      </div>
    `;
  }

  const { sum, isZero } = calculateMatchScoreSum(match);
  return getValidationPillHtml(sum, isZero);
}

function getValidationPillHtml(sum, isZero) {
  const sumFormatted = (sum > 0 ? '+' : '') + sum.toFixed(1);
  if (isZero) {
    return `
      <div class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-semibold border border-emerald-500/30">
        <i data-lucide="check-circle" class="w-3.5 h-3.5"></i>
        <span>合計 ±0.0 (OK)</span>
      </div>
    `;
  } else {
    const diff = (0 - sum).toFixed(1);
    const diffText = diff > 0 ? `+${diff}` : `${diff}`;
    return `
      <div class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-400 text-xs font-bold border border-rose-500/40 validation-error-glow">
        <i data-lucide="alert-circle" class="w-3.5 h-3.5"></i>
        <span>合計: ${sumFormatted} (差分: ${diffText})</span>
      </div>
    `;
  }
}

function getRankBadgeClass(rank) {
  const rankColors = {
    1: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    2: 'bg-blue-500/20 text-blue-300 border-blue-500/40',
    3: 'bg-slate-500/20 text-slate-300 border-slate-500/40',
    4: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  };
  return rankColors[rank] || 'bg-slate-700 text-slate-200 border-slate-600';
}

function updateMatchCardUIOnly(match, session) {
  const isChip = !!match.isChipSettlement;
  const isRawMode = match.inputMode === 'raw';

  // Update validation pill smoothly without re-rendering the whole card or breaking input focus
  const pillContainer = document.getElementById(`validation-pill-${match.id}`);
  if (pillContainer) {
    pillContainer.innerHTML = getMatchValidationPillHtml(match);
  }

  // Update rank selects & calculated score displays
  const sessionPlayers = session.playerIds || [];
  const rule = getScoringRuleById(match.ruleId);
  const startChips = rule.startingChips ?? 20;

  for (let seatIdx = 0; seatIdx < 4; seatIdx++) {
    const playerId = sessionPlayers[seatIdx] || '';
    const key = playerId || seatIdx;
    let record = match.records.find(r => r.playerId === playerId);
    if (!record) {
      record = match.records[seatIdx];
    }
    if (!record) continue;

    if (!isChip) {
      const rankSelect = document.getElementById(`rank-select-${match.id}-${key}`);
      if (rankSelect) {
        rankSelect.value = record.rank;
        rankSelect.className = `${isRawMode ? 'w-auto' : 'w-full sm:w-auto'} appearance-none text-center text-[10px] sm:text-[11px] font-bold py-0.5 px-1.5 rounded border ${getRankBadgeClass(record.rank)} bg-dark-850 cursor-pointer focus:outline-none transition flex-shrink-0`;
      }
    }

    if (isRawMode || isChip) {
      const calcEl = document.getElementById(`calc-score-${match.id}-${key}`);
      if (calcEl) {
        const scoreNum = parseFloat(record.score);
        const hasCalc = record.score !== '' && record.score !== null && record.score !== undefined && !isNaN(scoreNum);
        const ptColor = !hasCalc ? 'text-slate-500' : scoreNum > 0 ? 'text-emerald-400' : scoreNum < 0 ? 'text-rose-400' : 'text-slate-300';
        calcEl.textContent = !hasCalc ? '-' : `${scoreNum > 0 ? '+' : ''}${scoreNum.toFixed(1)}`;
        calcEl.className = `text-[10px] sm:text-xs font-mono-score font-bold ${ptColor} ml-auto truncate`;
      }
    }

    if (!isChip && isRawMode) {
      const tobiBtn = document.getElementById(`tobi-btn-${match.id}-${key}`);
      if (tobiBtn) {
        const tobiRole = record.tobiRole || '';
        const tobiLabel = tobiRole === 'tobi' ? '飛(-)' : tobiRole === 'tobashi' ? 'トバシ+' : 'トビ';
        const tobiClass = tobiRole === 'tobi'
          ? 'bg-rose-500/25 text-rose-300 border-rose-500/50 font-bold'
          : tobiRole === 'tobashi'
            ? 'bg-emerald-500/25 text-emerald-300 border-emerald-500/50 font-bold'
            : 'bg-dark-850 text-slate-400 border-slate-700/70 hover:text-slate-200';
        tobiBtn.textContent = tobiLabel;
        tobiBtn.className = `flex-1 text-[9px] sm:text-[10px] py-0.5 px-1 rounded border transition text-center truncate ${tobiClass}`;
      }
    }

    if (isChip) {
      const chipDiffEl = document.getElementById(`chip-diff-${match.id}-${key}`);
      if (chipDiffEl) {
        const chipNum = parseFloat(record.chips);
        const hasChip = record.chips !== '' && record.chips !== null && record.chips !== undefined && !isNaN(chipNum);
        const diff = hasChip ? Math.round((chipNum - startChips) * 10) / 10 : 0;
        chipDiffEl.textContent = !hasChip ? `持${startChips}` : `${diff > 0 ? '+' : ''}${diff}枚`;
        chipDiffEl.className = `text-[9px] sm:text-[10px] font-mono font-bold ${diff > 0 ? 'text-cyan-400' : diff < 0 ? 'text-rose-400' : 'text-slate-400'} truncate`;
      }
    }
  }

  lucide.createIcons();
}

// ============================================================================
// Stats & Aggregation
// ============================================================================
function toggleStatsLocationDropdown(e) {
  if (e) e.stopPropagation();
  const menu = document.getElementById('stats-location-dropdown-menu');
  if (menu) {
    menu.classList.toggle('hidden');
  }
}

function updateStatsLocationButtonLabel() {
  const labelEl = document.getElementById('stats-location-btn-label');
  if (!labelEl) return;

  const selected = state.statsSelectedLocations || [];
  if (selected.length === 0) {
    labelEl.textContent = 'すべての場所・卓';
    labelEl.className = 'truncate text-slate-200';
  } else if (selected.length === 1) {
    labelEl.textContent = selected[0];
    labelEl.className = 'truncate text-brand-400 font-semibold';
  } else if (selected.length === 2) {
    labelEl.textContent = `${selected[0]}, ${selected[1]}`;
    labelEl.className = 'truncate text-brand-400 font-semibold';
  } else {
    labelEl.textContent = `${selected.length}件選択中 (${selected[0]} ほか)`;
    labelEl.className = 'truncate text-brand-400 font-semibold';
  }
}

function populateStatsLocationFilter() {
  const listContainer = document.getElementById('stats-location-checkbox-list');
  if (!listContainer) return;

  const locations = [...new Set(state.sessions.map(s => s.location).filter(Boolean))];
  state.statsSelectedLocations = (state.statsSelectedLocations || []).filter(loc => locations.includes(loc));

  const isAllSelected = state.statsSelectedLocations.length === 0;

  let html = `
    <label class="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800/80 cursor-pointer transition text-xs">
      <div class="flex items-center gap-2 min-w-0">
        <input
          type="checkbox"
          ${isAllSelected ? 'checked' : ''}
          onchange="clearStatsLocationFilter()"
          class="w-3.5 h-3.5 rounded border-slate-600 text-brand-500 focus:ring-brand-500 cursor-pointer accent-emerald-500"
        >
        <span class="${isAllSelected ? 'text-brand-400 font-bold' : 'text-slate-300'} truncate">すべての場所・卓</span>
      </div>
      <span class="text-[10px] text-slate-500 font-mono">${state.sessions.length}卓</span>
    </label>
  `;

  locations.forEach(loc => {
    const isChecked = state.statsSelectedLocations.includes(loc);
    const sessionCount = state.sessions.filter(s => s.location === loc).length;
    const escapedLoc = escapeHtml(loc);

    html += `
      <label class="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800/80 cursor-pointer transition text-xs">
        <div class="flex items-center gap-2 min-w-0">
          <input
            type="checkbox"
            value="${escapedLoc}"
            ${isChecked ? 'checked' : ''}
            onchange="onStatsLocationCheckboxChange(this.value, this.checked)"
            class="w-3.5 h-3.5 rounded border-slate-600 text-brand-500 focus:ring-brand-500 cursor-pointer accent-emerald-500"
          >
          <span class="${isChecked ? 'text-white font-semibold' : 'text-slate-300'} truncate" title="${escapedLoc}">${escapedLoc}</span>
        </div>
        <span class="text-[10px] text-slate-500 font-mono flex-shrink-0">${sessionCount}卓</span>
      </label>
    `;
  });

  listContainer.innerHTML = html;
  updateStatsLocationButtonLabel();
}

function onStatsLocationCheckboxChange(locationName, isChecked) {
  const current = new Set(state.statsSelectedLocations || []);
  if (isChecked) {
    current.add(locationName);
  } else {
    current.delete(locationName);
  }
  state.statsSelectedLocations = [...current];
  populateStatsLocationFilter();
  renderStatsTable();
}

function clearStatsLocationFilter() {
  state.statsSelectedLocations = [];
  populateStatsLocationFilter();
  renderStatsTable();
}

function onStatsDateChange() {
  // Clear preset active styling when manual dates are changed
  document.querySelectorAll('.stats-preset-btn').forEach(btn => {
    btn.className = 'stats-preset-btn px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 transition active:scale-95 border border-slate-700/80';
  });
  renderStatsTable();
}

function setStatsDatePreset(preset) {
  const fromInput = document.getElementById('stats-date-from');
  const toInput = document.getElementById('stats-date-to');
  if (!fromInput || !toInput) return;

  const now = new Date();
  const todayStr = getTodayDateString();

  if (preset === 'ALL') {
    fromInput.value = '';
    toInput.value = '';
  } else if (preset === 'TODAY') {
    fromInput.value = todayStr;
    toInput.value = todayStr;
  } else if (preset === 'THIS_MONTH') {
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    fromInput.value = `${year}-${month}-01`;
    toInput.value = todayStr;
  } else if (preset === 'LAST_30') {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000);
    const y = thirtyDaysAgo.getFullYear();
    const m = String(thirtyDaysAgo.getMonth() + 1).padStart(2, '0');
    const d = String(thirtyDaysAgo.getDate()).padStart(2, '0');
    fromInput.value = `${y}-${m}-${d}`;
    toInput.value = todayStr;
  } else if (preset === 'THIS_YEAR') {
    const year = now.getFullYear();
    fromInput.value = `${year}-01-01`;
    toInput.value = todayStr;
  }

  // Update button active state
  document.querySelectorAll('.stats-preset-btn').forEach(btn => {
    btn.className = 'stats-preset-btn px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 transition active:scale-95 border border-slate-700/80';
  });
  const activeBtn = document.getElementById(`preset-btn-${preset}`);
  if (activeBtn) {
    activeBtn.className = 'stats-preset-btn px-2.5 py-1 rounded-lg text-xs font-semibold bg-brand-500 text-white transition active:scale-95 shadow-sm';
  }

  renderStatsTable();
}

function renderStatsTable() {
  const selectedLocations = state.statsSelectedLocations || [];
  const modeSelect = document.getElementById('stats-mode-filter');
  const statsMode = modeSelect ? modeSelect.value : 'combined'; // 'combined' | 'match_only' | 'chip_only'
  const fromDateInput = document.getElementById('stats-date-from');
  const toDateInput = document.getElementById('stats-date-to');
  const fromDate = fromDateInput ? fromDateInput.value : '';
  const toDate = toDateInput ? toDateInput.value : '';

  // Filter sessions by selected locations (multi-select) AND date range
  let filteredSessions = state.sessions.filter(s => {
    if (selectedLocations.length > 0 && !selectedLocations.includes(s.location)) {
      return false;
    }
    if (fromDate && s.date < fromDate) {
      return false;
    }
    if (toDate && s.date > toDate) {
      return false;
    }
    return true;
  });
  const sessionIds = new Set(filteredSessions.map(s => s.id));

  // Filter matches belonging to these sessions
  const filteredMatches = state.matches.filter(m => sessionIds.has(m.sessionId));
  const normalMatches = filteredMatches.filter(m => !m.isChipSettlement);

  // Update summary counts (総対局数はチップ精算パネルを含まない)
  document.getElementById('stats-total-sessions').textContent = filteredSessions.length;
  document.getElementById('stats-total-matches').textContent = normalMatches.length;
  document.getElementById('stats-location-count').textContent = new Set(filteredSessions.map(s => s.location)).size;

  // Aggregate stats per player
  const playerStats = {};

  // Initialize for all existing players
  state.players.forEach(p => {
    playerStats[p.id] = {
      id: p.id,
      name: p.name,
      matchCount: 0,
      chipCount: 0,
      r1: 0,
      r2: 0,
      r3: 0,
      r4: 0,
      rankSum: 0,
      matchScore: 0,
      chipScore: 0,
      totalScore: 0,
    };
  });

  // Calculate from matches
  filteredMatches.forEach(m => {
    const isChip = !!m.isChipSettlement;
    m.records.forEach(r => {
      if (!r.playerId) return;
      if (!playerStats[r.playerId]) {
        playerStats[r.playerId] = {
          id: r.playerId,
          name: `不明(${r.playerId})`,
          matchCount: 0,
          chipCount: 0,
          r1: 0,
          r2: 0,
          r3: 0,
          r4: 0,
          rankSum: 0,
          matchScore: 0,
          chipScore: 0,
          totalScore: 0,
        };
      }

      const st = playerStats[r.playerId];
      const val = parseFloat(r.score);
      const hasScore = !isNaN(val);

      if (isChip) {
        // チップ精算パネル：チップポイントのみ加算（1〜4位・対局数・平均順位には含めない）
        if (hasScore) {
          st.chipScore += val;
          st.chipCount++;
        }
      } else if (hasScore || r.rank) {
        st.matchCount++;
        if (hasScore) {
          st.matchScore += val;
        }
        const rank = parseInt(r.rank, 10);
        if (rank === 1) st.r1++;
        else if (rank === 2) st.r2++;
        else if (rank === 3) st.r3++;
        else if (rank === 4) st.r4++;
        if (rank >= 1 && rank <= 4) {
          st.rankSum += rank;
        }
      }
    });
  });

  // Active players count (with at least 1 match or chip entry)
  const activeCount = Object.values(playerStats).filter(st => st.matchCount > 0 || st.chipCount > 0).length;
  document.getElementById('stats-active-players').textContent = activeCount;

  // Convert to array and compute rates
  let statsArray = Object.values(playerStats).map(st => {
    const count = st.matchCount;
    const r1Rate = count > 0 ? (st.r1 / count) * 100 : 0;
    const r2Rate = count > 0 ? (st.r2 / count) * 100 : 0;
    const r3Rate = count > 0 ? (st.r3 / count) * 100 : 0;
    const r4Rate = count > 0 ? (st.r4 / count) * 100 : 0;
    const rentai = count > 0 ? ((st.r1 + st.r2) / count) * 100 : 0;
    const avgRank = count > 0 ? st.rankSum / count : 0;

    const matchScoreRounded = Math.round(st.matchScore * 10) / 10;
    const chipScoreRounded = Math.round(st.chipScore * 10) / 10;
    let displayScore = matchScoreRounded + chipScoreRounded;
    if (statsMode === 'match_only') {
      displayScore = matchScoreRounded;
    } else if (statsMode === 'chip_only') {
      displayScore = chipScoreRounded;
    }
    displayScore = Math.round(displayScore * 10) / 10;

    const avgScore = count > 0 ? displayScore / count : 0;

    return {
      ...st,
      matchScore: matchScoreRounded,
      chipScore: chipScoreRounded,
      totalScore: displayScore,
      r1Rate,
      r2Rate,
      r3Rate,
      r4Rate,
      rentai,
      avgRank,
      avgScore
    };
  });

  // Sort players (players with 0 activity placed at bottom)
  const sortCol = state.statsSort.column;
  const sortDir = state.statsSort.direction === 'asc' ? 1 : -1;

  statsArray.sort((a, b) => {
    const hasA = (a.matchCount > 0 || a.chipCount > 0);
    const hasB = (b.matchCount > 0 || b.chipCount > 0);
    if (!hasA && hasB) return 1;
    if (!hasB && hasA) return -1;

    let valA = a[sortCol];
    let valB = b[sortCol];

    if (sortCol === 'name') {
      return sortDir * a.name.localeCompare(b.name, 'ja');
    }
    if (sortCol === 'avgRank') {
      return (valA - valB) * (state.statsSort.direction === 'asc' ? 1 : -1);
    }

    return (valA - valB) * sortDir;
  });

  // Render Table Body
  const tbody = document.getElementById('stats-table-body');
  const emptyState = document.getElementById('stats-empty-state');
  if (!tbody) return;

  tbody.innerHTML = '';
  if (filteredMatches.length === 0) {
    if (emptyState) emptyState.classList.remove('hidden');
    return;
  }
  if (emptyState) emptyState.classList.add('hidden');

  statsArray.forEach((st, idx) => {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-800/40 transition border-b border-slate-800/60';

    const scoreColor = st.totalScore > 0 ? 'text-emerald-400 font-bold' : st.totalScore < 0 ? 'text-rose-400 font-bold' : 'text-slate-400';
    const chipColor = st.chipScore > 0 ? 'text-cyan-400 font-bold' : st.chipScore < 0 ? 'text-rose-400 font-bold' : 'text-slate-400';
    const avgScoreColor = st.avgScore > 0 ? 'text-emerald-400' : st.avgScore < 0 ? 'text-rose-400' : 'text-slate-400';
    const scoreSign = st.totalScore > 0 ? '+' : '';
    const chipSign = st.chipScore > 0 ? '+' : '';
    const avgScoreSign = st.avgScore > 0 ? '+' : '';

    tr.innerHTML = `
      <td class="py-3 px-3 sm:px-4 font-medium text-slate-200 flex items-center gap-2">
        <span class="w-5 text-center text-xs text-slate-500 font-mono">${idx + 1}</span>
        <span class="font-sans font-semibold">${escapeHtml(st.name)}</span>
      </td>
      <td class="py-3 px-3 sm:px-4 text-right ${scoreColor}">${scoreSign}${st.totalScore.toFixed(1)}</td>
      <td class="py-3 px-2 sm:px-3 text-right text-slate-200 font-bold">${st.matchCount > 0 ? st.avgRank.toFixed(2) : '-'}</td>
      <td class="py-3 px-2 sm:px-3 text-right text-slate-300 font-bold">${st.matchCount}</td>
      <td class="py-3 px-2 sm:px-3 text-right text-amber-300">
        ${st.r1} <span class="text-[10px] text-slate-400">(${st.r1Rate.toFixed(1)}%)</span>
      </td>
      <td class="py-3 px-2 sm:px-3 text-right text-blue-300">
        ${st.r2} <span class="text-[10px] text-slate-400">(${st.r2Rate.toFixed(1)}%)</span>
      </td>
      <td class="py-3 px-2 sm:px-3 text-right text-slate-300">
        ${st.r3} <span class="text-[10px] text-slate-400">(${st.r3Rate.toFixed(1)}%)</span>
      </td>
      <td class="py-3 px-2 sm:px-3 text-right text-rose-300">
        ${st.r4} <span class="text-[10px] text-slate-400">(${st.r4Rate.toFixed(1)}%)</span>
      </td>
      <td class="py-3 px-2 sm:px-3 text-right ${chipColor}">${chipSign}${st.chipScore.toFixed(1)}</td>
      <td class="py-3 px-2 sm:px-3 text-right text-slate-200 font-semibold">${st.rentai.toFixed(1)}%</td>
      <td class="py-3 px-3 sm:px-4 text-right ${avgScoreColor}">${st.matchCount > 0 ? avgScoreSign + st.avgScore.toFixed(2) : '-'}</td>
    `;

    tbody.appendChild(tr);
  });

  updateSortIcons();
}

function sortStats(column) {
  if (state.statsSort.column === column) {
    state.statsSort.direction = state.statsSort.direction === 'desc' ? 'asc' : 'desc';
  } else {
    state.statsSort.column = column;
    // For avgRank, default to asc (1.0 is top rank)
    state.statsSort.direction = (column === 'avgRank' || column === 'name') ? 'asc' : 'desc';
  }
  renderStatsTable();
}

function updateSortIcons() {
  const columns = ['name', 'matchCount', 'r1', 'r2', 'r3', 'r4', 'chipScore', 'rentai', 'avgRank', 'totalScore', 'avgScore'];
  columns.forEach(col => {
    const el = document.getElementById(`sort-icon-${col}`);
    if (!el) return;
    if (state.statsSort.column === col) {
      el.textContent = state.statsSort.direction === 'asc' ? '▲' : '▼';
      el.className = 'text-[10px] text-brand-400 font-bold';
    } else {
      el.textContent = '↕';
      el.className = 'text-[10px] text-slate-500';
    }
  });
}

// ============================================================================
// Players Management
// ============================================================================
function renderPlayersList() {
  const container = document.getElementById('players-list-grid');
  const totalBadge = document.getElementById('players-total-badge');
  const emptyState = document.getElementById('players-empty-state');
  if (!container) return;

  container.innerHTML = '';
  totalBadge.textContent = `${state.players.length}人`;

  if (state.players.length === 0) {
    if (emptyState) emptyState.classList.remove('hidden');
    return;
  }
  if (emptyState) emptyState.classList.add('hidden');

  state.players.forEach(p => {
    // Count matches participated
    const matchCount = state.matches.filter(m => m.records.some(r => r.playerId === p.id)).length;

    const card = document.createElement('div');
    card.className = 'bg-dark-900 border border-slate-700/80 rounded-xl p-3 flex items-center justify-between shadow-sm';
    card.innerHTML = `
      <div class="flex items-center gap-2.5 min-w-0">
        <div class="w-8 h-8 rounded-lg bg-slate-800 flex items-center justify-center font-bold text-xs text-brand-400">
          ${escapeHtml(p.name.charAt(0))}
        </div>
        <div class="min-w-0">
          <h4 class="text-sm font-bold text-white truncate" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</h4>
          <span class="text-[10px] text-slate-400">参加対局: ${matchCount}戦</span>
        </div>
      </div>
      <div class="flex items-center gap-1">
        <button onclick="openEditPlayerModal('${p.id}')" title="名前を変更" class="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition">
          <i data-lucide="edit" class="w-4 h-4"></i>
        </button>
        <button onclick="deletePlayer('${p.id}')" title="削除" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition">
          <i data-lucide="trash-2" class="w-4 h-4"></i>
        </button>
      </div>
    `;

    container.appendChild(card);
  });
}

function handleCreatePlayer(e) {
  e.preventDefault();
  const input = document.getElementById('new-player-name-input');
  const name = input.value.trim();
  if (!name) return;

  const newPlayer = {
    id: 'p_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
    name: name,
    createdAt: new Date().toISOString()
  };

  state.players.push(newPlayer);
  input.value = '';
  saveData();
  syncSinglePlayer(newPlayer);
  renderAll();
  showToast(`プレイヤー「${name}」を登録しました`, 'success');
}

function openEditPlayerModal(playerId) {
  const player = state.players.find(p => p.id === playerId);
  if (!player) return;

  document.getElementById('edit-player-id').value = player.id;
  document.getElementById('edit-player-name-input').value = player.name;
  document.getElementById('edit-player-modal').classList.remove('hidden');
  document.getElementById('edit-player-name-input').focus();
  lucide.createIcons();
}

function closeEditPlayerModal() {
  document.getElementById('edit-player-modal').classList.add('hidden');
}

function handleUpdatePlayerName(e) {
  e.preventDefault();
  const id = document.getElementById('edit-player-id').value;
  const newName = document.getElementById('edit-player-name-input').value.trim();
  if (!newName) return;

  const player = state.players.find(p => p.id === id);
  if (player) {
    player.name = newName;
    saveData();
    syncSinglePlayer(player);
    renderAll();
    closeEditPlayerModal();
    showToast(`名前を「${newName}」に更新しました`, 'success');
  }
}

function deletePlayer(playerId) {
  const player = state.players.find(p => p.id === playerId);
  if (!player) return;

  const matchCount = state.matches.filter(m => m.records.some(r => r.playerId === playerId)).length;
  if (matchCount > 0) {
    if (!confirm(`プレイヤー「${player.name}」には${matchCount}回の対局記録があります。削除すると戦績の表示に影響が出る可能性がありますが、削除しますか？`)) {
      return;
    }
  } else {
    if (!confirm(`プレイヤー「${player.name}」を削除しますか？`)) return;
  }

  state.players = state.players.filter(p => p.id !== playerId);

  // Clear from current session if sitting
  state.sessions.forEach(s => {
    if (s.playerIds) {
      s.playerIds = s.playerIds.map(pid => pid === playerId ? '' : pid);
    }
  });

  saveData();
  syncDeletePlayer(playerId);
  renderAll();
  showToast(`プレイヤー「${player.name}」を削除しました`, 'info');
}

// ============================================================================
// Session Modals & Actions
// ============================================================================
function openNewSessionModal() {
  document.getElementById('session-modal-title').innerHTML = `
    <i data-lucide="plus-circle" class="w-5 h-5 text-brand-400"></i>
    新規対局セッションを作成
  `;
  document.getElementById('modal-session-id').value = '';
  document.getElementById('modal-session-date').value = getTodayDateString();
  document.getElementById('modal-session-location').value = '自宅卓';

  // Hide delete button on new session creation
  const delBtn = document.getElementById('modal-delete-session-btn');
  if (delBtn) delBtn.classList.add('hidden');

  populateModalPlayerSelects(['', '', '', '']);
  populateModalLocationSuggestions();

  document.getElementById('session-modal').classList.remove('hidden');
  lucide.createIcons();
}

function openEditCurrentSessionModal() {
  const session = getCurrentSession();
  if (!session) return;

  document.getElementById('session-modal-title').innerHTML = `
    <i data-lucide="settings" class="w-5 h-5 text-brand-400"></i>
    セッション設定を変更
  `;
  document.getElementById('modal-session-id').value = session.id;
  document.getElementById('modal-session-date').value = session.date;
  document.getElementById('modal-session-location').value = session.location;

  // Show delete button on existing session edit
  const delBtn = document.getElementById('modal-delete-session-btn');
  if (delBtn) delBtn.classList.remove('hidden');

  populateModalPlayerSelects(session.playerIds || ['', '', '', '']);
  populateModalLocationSuggestions();

  document.getElementById('session-modal').classList.remove('hidden');
  lucide.createIcons();
}

function setModalDateShortcut(offsetDays) {
  const dateInput = document.getElementById('modal-session-date');
  if (!dateInput) return;
  if (offsetDays === 0) {
    dateInput.value = getTodayDateString();
  } else if (offsetDays === -1) {
    dateInput.value = getYesterdayDateString();
  } else {
    const d = new Date(Date.now() + offsetDays * 86400000);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    dateInput.value = `${year}-${month}-${day}`;
  }
}

function handleDeleteCurrentSessionClick() {
  const session = getCurrentSession();
  if (!session) {
    showToast('削除対象のセッションがありません', 'warning');
    return;
  }
  deleteSession(session.id);
}

function deleteSession(sessionId) {
  const session = state.sessions.find(s => s.id === sessionId);
  if (!session) return;

  const sessionMatches = state.matches.filter(m => m.sessionId === sessionId);
  const matchCount = sessionMatches.length;

  const msg = `セッション「${session.date} ${session.location || '卓'}」を削除しますか？\n\n※このセッションに含まれる全${matchCount}戦の対局記録・精算データもすべて削除されます。この操作は取り消せません。`;
  if (!confirm(msg)) {
    return;
  }

  // Filter out session and its matches
  state.sessions = state.sessions.filter(s => s.id !== sessionId);
  state.matches = state.matches.filter(m => m.sessionId !== sessionId);

  // Switch current session if deleted
  if (state.currentSessionId === sessionId) {
    state.currentSessionId = state.sessions.length > 0 ? state.sessions[0].id : null;
  }

  // If no sessions left, create a fresh default session
  if (state.sessions.length === 0) {
    const now = new Date();
    const defaultSession = {
      id: 's_default_' + Date.now(),
      date: getTodayDateString(),
      location: '自宅卓',
      playerIds: state.players.slice(0, 4).map(p => p.id),
      createdAt: now.toISOString()
    };
    state.sessions = [defaultSession];
    state.currentSessionId = defaultSession.id;
  }

  saveData();
  syncDeleteSession(sessionId);
  closeSessionModal();
  renderAll();
  showToast('セッションを削除しました', 'info');
}

function closeSessionModal() {
  document.getElementById('session-modal').classList.add('hidden');
}

function populateModalPlayerSelects(currentSelectedIds) {
  modalSelectedPlayerIds = (currentSelectedIds || [])
    .filter(pid => pid && state.players.some(p => p.id === pid))
    .slice(0, 4);
  renderModalPlayerSelector();
}

function renderModalPlayerSelector() {
  renderMultiPlayerSelector({
    selectedIds: modalSelectedPlayerIds,
    previewContainerId: 'modal-selected-preview',
    listContainerId: 'modal-player-list',
    countBadgeId: 'modal-player-count-badge',
    onToggleFnName: 'toggleModalPlayer'
  });
}

function toggleModalPlayer(playerId) {
  const idx = modalSelectedPlayerIds.indexOf(playerId);
  if (idx !== -1) {
    modalSelectedPlayerIds.splice(idx, 1);
  } else {
    if (modalSelectedPlayerIds.length >= 4) {
      showToast('参加プレイヤーは4名まで選択できます（先に選択中のプレイヤーを解除してください）', 'warning');
      return;
    }
    modalSelectedPlayerIds.push(playerId);
  }
  renderModalPlayerSelector();
}

function clearModalPlayerSelection() {
  modalSelectedPlayerIds = [];
  renderModalPlayerSelector();
}

function populateModalLocationSuggestions() {
  const container = document.getElementById('modal-location-suggestions');
  if (!container) return;

  const pastLocations = [...new Set(state.sessions.map(s => s.location).filter(Boolean))];
  const defaults = ['自宅卓', '新宿A卓', '新宿B卓', '秋葉原卓', '部室卓', '大会予選'];
  const allSuggestions = [...new Set([...pastLocations, ...defaults])].slice(0, 6);

  container.innerHTML = '';
  allSuggestions.forEach(loc => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 hover:bg-brand-600 hover:text-white transition';
    btn.textContent = loc;
    btn.onclick = () => {
      document.getElementById('modal-session-location').value = loc;
    };
    container.appendChild(btn);
  });
}

function handleSaveSession(e) {
  e.preventDefault();
  const sessionId = document.getElementById('modal-session-id').value;
  const date = document.getElementById('modal-session-date').value;
  const location = document.getElementById('modal-session-location').value.trim();

  if (state.players.length >= 4 && modalSelectedPlayerIds.length < 4) {
    showToast(`現在${modalSelectedPlayerIds.length}名選択中です。参加プレイヤーを4名選択してください`, 'warning');
    return;
  }

  const playerIds = [0, 1, 2, 3].map(i => modalSelectedPlayerIds[i] || '');

  let savedSession = null;

  if (!sessionId) {
    // Create new
    const newSession = {
      id: 's_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
      date: date,
      location: location,
      playerIds: playerIds,
      createdAt: new Date().toISOString()
    };
    state.sessions.unshift(newSession);
    state.currentSessionId = newSession.id;
    savedSession = newSession;
    showToast('新しい対局セッションを作成しました', 'success');
  } else {
    // Update existing
    const session = state.sessions.find(s => s.id === sessionId);
    if (session) {
      const oldPlayerIds = [...(session.playerIds || [])];
      session.date = date;
      session.location = location;
      session.playerIds = playerIds;
      const updatedMatches = remapSessionMatchPlayers(session, oldPlayerIds, playerIds);
      savedSession = session;
      if (updatedMatches > 0) {
        showToast(`セッション設定と記録済み${updatedMatches}件のDBデータを更新しました`, 'success');
      } else {
        showToast('セッション設定を更新しました', 'success');
      }
    }
  }

  saveData();
  if (savedSession) {
    claimSessionEditorLock(savedSession);
    syncSingleSession(savedSession);
  }
  closeSessionModal();
  renderAll();
}

// ============================================================================
// Data Backup, Import & Export
// ============================================================================
function exportDataToFile() {
  const exportPayload = {
    version: '1.1',
    exportedAt: new Date().toISOString(),
    players: state.players,
    sessions: state.sessions,
    matches: state.matches,
    scoringRules: state.scoringRules
  };

  const jsonStr = JSON.stringify(exportPayload, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateStr = getTodayDateString().replace(/-/g, '');
  a.href = url;
  a.download = `scoretrack_backup_${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('JSONファイルをダウンロードしました', 'success');
}

function copyDataToClipboard() {
  const exportPayload = {
    version: '1.1',
    exportedAt: new Date().toISOString(),
    players: state.players,
    sessions: state.sessions,
    matches: state.matches,
    scoringRules: state.scoringRules
  };
  const jsonStr = JSON.stringify(exportPayload, null, 2);
  navigator.clipboard.writeText(jsonStr).then(() => {
    showToast('クリップボードにバックアップJSONをコピーしました', 'success');
  }).catch(() => {
    showToast('コピーに失敗しました', 'error');
  });
}

function handleFileImport(e) {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (event) => {
    try {
      const data = JSON.parse(event.target.result);
      applyImportedData(data);
    } catch (err) {
      showToast('無効なJSONファイルです', 'error');
    }
  };
  reader.readAsText(file);
}

function handleTextImport() {
  const textarea = document.getElementById('json-import-textarea');
  const text = textarea.value.trim();
  if (!text) {
    showToast('JSON文字列を入力してください', 'warning');
    return;
  }
  try {
    const data = JSON.parse(text);
    applyImportedData(data);
    textarea.value = '';
  } catch (err) {
    showToast('JSONの解析に失敗しました。書式をご確認ください', 'error');
  }
}

function applyImportedData(data) {
  if (!data || (!data.players && !data.sessions && !data.matches)) {
    showToast('復元に必要なデータが含まれていません', 'error');
    return;
  }

  if (!confirm('既存のデータが上書きされます。インポートを実行しますか？')) {
    return;
  }

  state.players = Array.isArray(data.players) ? data.players : [];
  state.sessions = Array.isArray(data.sessions) ? data.sessions : [];
  state.matches = Array.isArray(data.matches) ? data.matches : [];
  if (Array.isArray(data.scoringRules) && data.scoringRules.length > 0) {
    state.scoringRules = data.scoringRules;
  }
  ensureScoringRules();
  state.currentSessionId = state.sessions[0]?.id || null;

  saveData();
  renderAll();
  showToast('データを正常に復元しました', 'success');
}

function loadSampleData() {
  if (!confirm('デモ用のサンプル対局データをロードしますか？（現在のデータは置き換えられます）')) {
    return;
  }

  const now = new Date();
  const players = [
    { id: 'p_sakura', name: '佐倉', createdAt: now.toISOString() },
    { id: 'p_takahashi', name: '高橋', createdAt: now.toISOString() },
    { id: 'p_watanabe', name: '渡辺', createdAt: now.toISOString() },
    { id: 'p_kobayashi', name: '小林', createdAt: now.toISOString() },
    { id: 'p_suzuki', name: '鈴木', createdAt: now.toISOString() },
  ];

  const session1 = {
    id: 's_sample_1',
    date: getTodayDateString(),
    location: '新宿A卓',
    playerIds: ['p_sakura', 'p_takahashi', 'p_watanabe', 'p_kobayashi'],
    createdAt: now.toISOString()
  };

  const session2 = {
    id: 's_sample_2',
    date: getYesterdayDateString(),
    location: '自宅卓',
    playerIds: ['p_sakura', 'p_suzuki', 'p_watanabe', 'p_kobayashi'],
    createdAt: new Date(Date.now() - 86400000).toISOString()
  };

  const matches = [
    // Session 1: 3 matches
    {
      id: 'm_s1_1',
      sessionId: 's_sample_1',
      roundNumber: 1,
      records: [
        { playerId: 'p_sakura', score: '48.5', rank: 1, manualRank: false },
        { playerId: 'p_takahashi', score: '12.2', rank: 2, manualRank: false },
        { playerId: 'p_watanabe', score: '-15.4', rank: 3, manualRank: false },
        { playerId: 'p_kobayashi', score: '-45.3', rank: 4, manualRank: false },
      ],
      createdAt: now.toISOString()
    },
    {
      id: 'm_s1_2',
      sessionId: 's_sample_1',
      roundNumber: 2,
      records: [
        { playerId: 'p_sakura', score: '-18.0', rank: 3, manualRank: false },
        { playerId: 'p_takahashi', score: '35.6', rank: 1, manualRank: false },
        { playerId: 'p_watanabe', score: '14.4', rank: 2, manualRank: false },
        { playerId: 'p_kobayashi', score: '-32.0', rank: 4, manualRank: false },
      ],
      createdAt: now.toISOString()
    },
    {
      id: 'm_s1_3',
      sessionId: 's_sample_1',
      roundNumber: 3,
      records: [
        { playerId: 'p_sakura', score: '52.1', rank: 1, manualRank: false },
        { playerId: 'p_takahashi', score: '-38.4', rank: 4, manualRank: false },
        { playerId: 'p_watanabe', score: '-22.7', rank: 3, manualRank: false },
        { playerId: 'p_kobayashi', score: '9.0', rank: 2, manualRank: false },
      ],
      createdAt: now.toISOString()
    },
    // Session 2: 2 matches
    {
      id: 'm_s2_1',
      sessionId: 's_sample_2',
      roundNumber: 1,
      records: [
        { playerId: 'p_sakura', score: '24.0', rank: 2, manualRank: false },
        { playerId: 'p_suzuki', score: '41.5', rank: 1, manualRank: false },
        { playerId: 'p_watanabe', score: '-18.5', rank: 3, manualRank: false },
        { playerId: 'p_kobayashi', score: '-47.0', rank: 4, manualRank: false },
      ],
      createdAt: new Date(Date.now() - 86400000).toISOString()
    },
    {
      id: 'm_s2_2',
      sessionId: 's_sample_2',
      roundNumber: 2,
      records: [
        { playerId: 'p_sakura', score: '-36.2', rank: 4, manualRank: false },
        { playerId: 'p_suzuki', score: '-12.0', rank: 3, manualRank: false },
        { playerId: 'p_watanabe', score: '15.8', rank: 2, manualRank: false },
        { playerId: 'p_kobayashi', score: '32.4', rank: 1, manualRank: false },
      ],
      createdAt: new Date(Date.now() - 86400000).toISOString()
    },
  ];

  state.players = players;
  state.sessions = [session1, session2];
  state.matches = matches;
  state.currentSessionId = session1.id;

  saveData();
  renderAll();
  switchTab('session');
  showToast('サンプル対局データを投入しました', 'success');
}

function confirmResetAllData() {
  if (!confirm('本当にすべてのデータを初期化しますか？この操作は取り消せません。')) return;

  localStorage.removeItem(STORAGE_KEYS.PLAYERS);
  localStorage.removeItem(STORAGE_KEYS.SESSIONS);
  localStorage.removeItem(STORAGE_KEYS.MATCHES);
  localStorage.removeItem(STORAGE_KEYS.CURRENT_SESSION);

  initializeDefaultData();
  renderAll();
  switchTab('session');
  showToast('データを全初期化しました', 'info');
}

// ============================================================================
// Utilities
// ============================================================================
function getTodayDateString() {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getYesterdayDateString() {
  const d = new Date(Date.now() - 86400000);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  const typeStyles = {
    success: 'bg-emerald-600 text-white border-emerald-400',
    error: 'bg-rose-600 text-white border-rose-400',
    warning: 'bg-amber-600 text-white border-amber-400',
    info: 'bg-slate-800 text-slate-100 border-slate-600'
  };

  const icons = {
    success: 'check-circle-2',
    error: 'alert-triangle',
    warning: 'alert-circle',
    info: 'info'
  };

  toast.className = `flex items-center gap-2.5 px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-medium shadow-2xl transition-all duration-300 transform translate-y-2 opacity-0 pointer-events-auto ${typeStyles[type] || typeStyles.info}`;
  toast.innerHTML = `
    <i data-lucide="${icons[type] || 'info'}" class="w-4 h-4 flex-shrink-0"></i>
    <span>${escapeHtml(message)}</span>
  `;

  container.appendChild(toast);
  lucide.createIcons();

  requestAnimationFrame(() => {
    toast.classList.remove('translate-y-2', 'opacity-0');
  });

  setTimeout(() => {
    toast.classList.add('opacity-0', 'translate-y-2');
    setTimeout(() => toast.remove(), 300);
  }, 2800);
}

// ============================================================================
// TAB: 精算・会計（Settlement View & Calculations）
// ============================================================================

function ensureSessionSettlement(session) {
  if (!session) return null;
  if (!session.settlement) {
    session.settlement = {
      rate: 100,
      tableFee: 0,
      players: {}
    };
  }
  if (session.settlement.rate === undefined || session.settlement.rate === null) {
    session.settlement.rate = 100;
  }
  if (session.settlement.tableFee === undefined || session.settlement.tableFee === null) {
    session.settlement.tableFee = 0;
  }
  if (!session.settlement.players) {
    session.settlement.players = {};
  }
  return session.settlement;
}

function renderSettlementView() {
  const session = getCurrentSession();
  const dateEl = document.getElementById('settlement-session-date');
  const locEl = document.getElementById('settlement-session-location');
  const matchesEl = document.getElementById('settlement-session-matches');
  const container = document.getElementById('settlement-player-cards');
  const rateInput = document.getElementById('settlement-rate-input');
  const tableFeeInput = document.getElementById('settlement-table-fee-input');

  if (!session) {
    if (dateEl) dateEl.textContent = '-';
    if (locEl) locEl.textContent = '-';
    if (matchesEl) matchesEl.textContent = '0戦';
    if (container) container.innerHTML = '<div class="col-span-full text-center py-10 text-slate-400 text-xs">セッションが選択されていません</div>';
    return;
  }

  const currentMatches = state.matches.filter(m => m.sessionId === session.id);
  const settlement = ensureSessionSettlement(session);

  if (dateEl) dateEl.textContent = session.date;
  if (locEl) locEl.textContent = session.location;
  if (matchesEl) matchesEl.textContent = `全${currentMatches.length}戦`;

  // Sync inputs with state
  if (rateInput && document.activeElement !== rateInput) {
    rateInput.value = settlement.rate;
  }
  if (tableFeeInput && document.activeElement !== tableFeeInput) {
    tableFeeInput.value = settlement.tableFee || '';
  }

  const feePerPerson = Math.round((parseFloat(settlement.tableFee) || 0) / 4);
  const feeDisplay = document.getElementById('settlement-fee-per-person');
  if (feeDisplay) {
    feeDisplay.textContent = `1人あたり: ¥${feePerPerson.toLocaleString()}`;
  }

  // Render 4 player cards
  renderSettlementPlayerCards(session, currentMatches, settlement);

  // Update Summary & Integrity Check
  updateSettlementSummary(session, currentMatches, settlement);
}

function renderSettlementPlayerCards(session, currentMatches, settlement) {
  const container = document.getElementById('settlement-player-cards');
  if (!container) return;

  container.innerHTML = '';
  const playerIds = session.playerIds || ['', '', '', ''];
  const rate = parseFloat(settlement.rate) || 0;
  const tableFee = parseFloat(settlement.tableFee) || 0;
  const feeShare = Math.round(tableFee / 4);

  playerIds.forEach((pid, seatIdx) => {
    const player = state.players.find(p => p.id === pid);
    const playerName = player ? player.name : `席${seatIdx + 1}(未設定)`;

    // Calculate total points
    let totalPoints = 0;
    let matchCount = 0;
    currentMatches.forEach(m => {
      const rec = m.records.find(r => r.playerId === pid);
      if (rec && rec.score !== '' && rec.score !== null && rec.score !== undefined) {
        const s = parseFloat(rec.score);
        if (!isNaN(s)) {
          totalPoints += s;
          matchCount++;
        }
      }
    });
    totalPoints = Math.round(totalPoints * 10) / 10;

    // Get settlement data for this player
    const pData = settlement.players[pid] || { food: 0, paid: 0 };
    const food = parseFloat(pData.food) || 0;
    const paid = parseFloat(pData.paid) || 0;

    // Game Profit
    const gameProfit = Math.round(totalPoints * rate);

    // Due Amount = (Fee / 4) + Food - GameProfit
    // Positive = Pay, Negative = Receive
    const dueAmount = Math.round(feeShare + food - gameProfit);

    const card = document.createElement('div');
    card.id = `settlement-card-${pid || seatIdx}`;
    card.className = `bg-dark-900/90 border border-slate-700/80 rounded-2xl p-3.5 border-l-4 ${SEAT_BORDER_CLASSES[seatIdx]} shadow-md space-y-3`;

    // Points display formatting
    const ptSign = totalPoints > 0 ? '+' : '';
    const ptColor = totalPoints > 0 ? 'text-emerald-400 font-bold' : totalPoints < 0 ? 'text-rose-400 font-bold' : 'text-slate-300';

    // Game Profit display formatting
    const profitSign = gameProfit > 0 ? '+' : '';
    const profitColor = gameProfit > 0 ? 'text-emerald-400' : gameProfit < 0 ? 'text-rose-400' : 'text-slate-300';
    const profitLabel = gameProfit > 0 ? '(勝ち)' : gameProfit < 0 ? '(負け)' : '';

    // Due Amount Box styling
    let dueBoxHtml = '';
    if (dueAmount > 0) {
      dueBoxHtml = `
        <div class="p-2.5 rounded-xl bg-rose-950/30 border border-rose-900/60">
          <div class="flex items-center justify-between text-[11px] text-rose-300">
            <span class="font-bold flex items-center gap-1"><i data-lucide="arrow-up-right" class="w-3.5 h-3.5"></i>支払う金額</span>
            <span class="text-[10px] text-rose-400">請求額</span>
          </div>
          <div class="text-xl sm:text-2xl font-black text-rose-300 font-mono-score mt-0.5" id="due-display-${pid || seatIdx}">
            ¥${dueAmount.toLocaleString()}
          </div>
        </div>
      `;
    } else if (dueAmount < 0) {
      const receiveAmount = Math.abs(dueAmount);
      dueBoxHtml = `
        <div class="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-900/60">
          <div class="flex items-center justify-between text-[11px] text-emerald-300">
            <span class="font-bold flex items-center gap-1"><i data-lucide="arrow-down-left" class="w-3.5 h-3.5"></i>受け取る金額</span>
            <span class="text-[10px] text-emerald-400">配分額</span>
          </div>
          <div class="text-xl sm:text-2xl font-black text-emerald-300 font-mono-score mt-0.5" id="due-display-${pid || seatIdx}">
            ¥${receiveAmount.toLocaleString()}
          </div>
        </div>
      `;
    } else {
      dueBoxHtml = `
        <div class="p-2.5 rounded-xl bg-slate-800/40 border border-slate-700/60">
          <div class="flex items-center justify-between text-[11px] text-slate-400">
            <span class="font-bold">精算なし</span>
          </div>
          <div class="text-xl font-black text-slate-300 font-mono-score mt-0.5" id="due-display-${pid || seatIdx}">
            ¥0
          </div>
        </div>
      `;
    }

    // Change Calculation
    const changeHtml = getPlayerChangeHtml(dueAmount, paid, pid || seatIdx);

    card.innerHTML = `
      <!-- Player Header -->
      <div class="flex items-center justify-between border-b border-slate-700/60 pb-2">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="text-[10px] font-black px-1.5 py-0.5 rounded bg-slate-800 ${SEAT_COLORS[seatIdx]}">${SEAT_SHORT[seatIdx]}</span>
          <span class="text-sm font-bold text-white truncate" title="${escapeHtml(playerName)}">${escapeHtml(playerName)}</span>
        </div>
        <span class="text-[10px] text-slate-400 font-mono">${matchCount}戦参加</span>
      </div>

      <!-- 1. Game Results & Profit -->
      <div class="bg-dark-850 p-2.5 rounded-xl border border-slate-700/60 space-y-1 text-xs">
        <div class="flex items-center justify-between">
          <span class="text-[11px] text-slate-400">① 対局結果:</span>
          <span class="font-mono-score text-xs ${ptColor}">${ptSign}${totalPoints.toFixed(1)} pt</span>
        </div>
        <div class="flex items-center justify-between pt-1 border-t border-slate-800">
          <span class="text-[11px] text-slate-400">② ゲーム損益:</span>
          <div class="text-right">
            <span class="font-mono-score text-sm font-bold ${profitColor}" id="profit-display-${pid || seatIdx}">
              ${profitSign}¥${gameProfit.toLocaleString()}
            </span>
            <span class="text-[10px] text-slate-400 block">${profitLabel}</span>
          </div>
        </div>
      <!-- 3. Food Cost Input (Simple numeric textbox without presets) -->
      <div>
        <label class="block text-[11px] font-semibold text-amber-300 mb-1 flex items-center justify-between">
          <span class="flex items-center gap-1"><i data-lucide="utensils" class="w-3 h-3"></i>③ 飲食代（個別）</span>
          <span class="text-[10px] text-slate-500 font-normal">各自の飲食費</span>
        </label>
        <div class="relative">
          <span class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 font-bold text-xs">¥</span>
          <input
            type="number"
            id="input-food-${pid || seatIdx}"
            min="0"
            step="1"
            inputmode="numeric"
            value="${food || ''}"
            placeholder="0"
            oninput="handlePlayerFoodChange('${pid || seatIdx}', this.value)"
            class="w-full bg-dark-850 border border-slate-700 focus:border-amber-400 rounded-lg py-2 pl-7 pr-8 text-right text-sm font-mono-score font-bold text-white focus:outline-none transition"
          >
          <span class="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-[10px]">円</span>
        </div>
      </div>

      <!-- 4. Due Amount Display -->
      <div id="due-box-container-${pid || seatIdx}">
        ${dueBoxHtml}
      </div>

      <!-- 5. Paid Cash Input (Simple numeric textbox without preset buttons) -->
      <div class="space-y-1.5 pt-1 border-t border-slate-800">
        <label class="block text-[11px] font-semibold text-slate-300 flex items-center justify-between">
          <span class="flex items-center gap-1"><i data-lucide="wallet" class="w-3 h-3 text-brand-400"></i>⑤ 出したお金（預かり金）</span>
          <span class="text-[10px] text-slate-500 font-normal">財布から出された現金</span>
        </label>
        <div class="relative">
          <span class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 font-bold text-xs">¥</span>
          <input
            type="number"
            id="input-paid-${pid || seatIdx}"
            min="0"
            step="1"
            inputmode="numeric"
            value="${paid || ''}"
            placeholder="0"
            oninput="handlePlayerPaidChange('${pid || seatIdx}', this.value)"
            class="w-full bg-dark-850 border border-slate-700 focus:border-brand-500 rounded-lg py-2 pl-7 pr-8 text-right text-sm font-mono-score font-bold text-white focus:outline-none transition"
          >
          <span class="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-[10px]">円</span>
        </div>
      </div>

      <!-- 6. Change Display -->
      <div id="change-display-${pid || seatIdx}">
        ${changeHtml}
      </div>
    `;

    container.appendChild(card);
  });
}

function getDueBoxHtml(dueAmount, pid) {
  if (dueAmount > 0) {
    return `
      <div class="p-2.5 rounded-xl bg-rose-950/30 border border-rose-900/60">
        <div class="flex items-center justify-between text-[11px] text-rose-300">
          <span class="font-bold flex items-center gap-1"><i data-lucide="arrow-up-right" class="w-3.5 h-3.5"></i>支払う金額</span>
          <span class="text-[10px] text-rose-400">請求額</span>
        </div>
        <div class="text-xl sm:text-2xl font-black text-rose-300 font-mono-score mt-0.5" id="due-display-${pid}">
          ¥${dueAmount.toLocaleString()}
        </div>
      </div>
    `;
  } else if (dueAmount < 0) {
    const receiveAmount = Math.abs(dueAmount);
    return `
      <div class="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-900/60">
        <div class="flex items-center justify-between text-[11px] text-emerald-300">
          <span class="font-bold flex items-center gap-1"><i data-lucide="arrow-down-left" class="w-3.5 h-3.5"></i>受け取る金額</span>
          <span class="text-[10px] text-emerald-400">配分額</span>
        </div>
        <div class="text-xl sm:text-2xl font-black text-emerald-300 font-mono-score mt-0.5" id="due-display-${pid}">
          ¥${receiveAmount.toLocaleString()}
        </div>
      </div>
    `;
  } else {
    return `
      <div class="p-2.5 rounded-xl bg-slate-800/40 border border-slate-700/60">
        <div class="flex items-center justify-between text-[11px] text-slate-400">
          <span class="font-bold">精算なし</span>
        </div>
        <div class="text-xl font-black text-slate-300 font-mono-score mt-0.5" id="due-display-${pid}">
          ¥0
        </div>
      </div>
    `;
  }
}

function getPlayerChangeHtml(dueAmount, paid, playerKey) {
  if (dueAmount > 0) {
    // Player has to pay
    if (!paid || paid === 0) {
      return `
        <div class="p-2 rounded-lg bg-slate-800/60 border border-slate-700 text-xs text-slate-400 flex items-center justify-between">
          <span>⑥ お釣り状況:</span>
          <span class="text-slate-400">未払い</span>
        </div>
      `;
    }

    const change = paid - dueAmount;
    if (change === 0) {
      return `
        <div class="p-2 rounded-lg bg-emerald-950/30 border border-emerald-900/60 text-xs text-emerald-300 flex items-center justify-between">
          <span>⑥ お釣り:</span>
          <span class="font-bold flex items-center gap-1 font-mono-score"><i data-lucide="check" class="w-3.5 h-3.5 text-emerald-400"></i>お釣りなし (ピッタリ)</span>
        </div>
      `;
    } else if (change > 0) {
      return `
        <div class="p-2 rounded-lg bg-teal-950/40 border border-teal-900/60 text-xs text-teal-200 flex items-center justify-between">
          <span>⑥ お釣り:</span>
          <span class="font-bold text-sm text-teal-300 font-mono-score">¥${change.toLocaleString()} を返却</span>
        </div>
      `;
    } else {
      const shortage = Math.abs(change);
      return `
        <div class="p-2 rounded-lg bg-rose-950/40 border border-rose-900/60 text-xs text-rose-300 flex items-center justify-between validation-error-glow">
          <span>⑥ 不足金額:</span>
          <span class="font-bold text-sm text-rose-400 font-mono-score">あと ¥${shortage.toLocaleString()} 必要</span>
        </div>
      `;
    }
  } else if (dueAmount < 0) {
    // Player is receiving payout
    const receiveAmount = Math.abs(dueAmount);
    return `
      <div class="p-2 rounded-lg bg-emerald-950/40 border border-emerald-900/60 text-xs text-emerald-300 flex items-center justify-between">
        <span>⑥ 配分受け取り:</span>
        <span class="font-bold text-sm text-emerald-400 font-mono-score">¥${receiveAmount.toLocaleString()} を渡す</span>
      </div>
    `;
  } else {
    return `
      <div class="p-2 rounded-lg bg-slate-800/40 border border-slate-700/60 text-xs text-slate-400 flex items-center justify-between">
        <span>⑥ 精算なし:</span>
        <span class="font-mono-score">¥0</span>
      </div>
    `;
  }
}

function updateSettlementSummary(session, currentMatches, settlement) {
  const venueTotalEl = document.getElementById('summary-venue-total');
  const collectTotalEl = document.getElementById('summary-collect-total');
  const cashCollectedEl = document.getElementById('summary-cash-collected');
  const changeTotalEl = document.getElementById('summary-change-total');
  const badgeEl = document.getElementById('settlement-integrity-badge');
  const notesText = document.getElementById('settlement-notes-text');

  if (!venueTotalEl || !settlement) return;

  const tableFee = parseFloat(settlement.tableFee) || 0;
  const rate = parseFloat(settlement.rate) || 0;
  const feeShare = Math.round(tableFee / 4);

  const playerIds = session.playerIds || ['', '', '', ''];
  let totalFood = 0;
  let totalDue = 0;
  let totalCashCollected = 0;
  let totalChangeToReturn = 0;
  let totalPointsSum = 0;

  playerIds.forEach(pid => {
    // Score sum
    let pScore = 0;
    currentMatches.forEach(m => {
      const rec = m.records.find(r => r.playerId === pid);
      if (rec && rec.score !== '' && rec.score !== null && rec.score !== undefined) {
        const s = parseFloat(rec.score);
        if (!isNaN(s)) pScore += s;
      }
    });
    totalPointsSum += pScore;

    const pData = settlement.players[pid] || { food: 0, paid: 0 };
    const food = parseFloat(pData.food) || 0;
    const paid = parseFloat(pData.paid) || 0;

    totalFood += food;
    totalCashCollected += paid;

    const gameProfit = Math.round(pScore * rate);
    const due = Math.round(feeShare + food - gameProfit);
    totalDue += due;

    if (due > 0 && paid > due) {
      totalChangeToReturn += (paid - due);
    }
  });

  const venueTotal = tableFee + totalFood;

  venueTotalEl.textContent = `¥${venueTotal.toLocaleString()}`;
  collectTotalEl.textContent = `¥${totalDue.toLocaleString()}`;
  cashCollectedEl.textContent = `¥${totalCashCollected.toLocaleString()}`;
  changeTotalEl.textContent = `¥${totalChangeToReturn.toLocaleString()}`;

  // Integrity validation
  const diff = venueTotal - totalDue;
  const isConsistent = Math.abs(diff) < 2; // allowance for rounding

  if (isConsistent) {
    badgeEl.innerHTML = `
      <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-bold border border-emerald-500/40">
        <i data-lucide="check-circle-2" class="w-4 h-4"></i>
        <span>✓ 合計金額が一致しています（整合性OK）</span>
      </div>
    `;
    notesText.innerHTML = `
      <span class="text-emerald-300 font-semibold">整合性正常:</span> 会場への総支払額（¥${venueTotal.toLocaleString()}）とテーブル全体の徴収合計（¥${totalDue.toLocaleString()}）が完全に一致しています。幹事は集まった現金からお釣りを返却し、会場へお支払いください。
    `;
  } else {
    const diffText = diff > 0 ? `+¥${diff.toLocaleString()} 不足` : `-¥${Math.abs(diff).toLocaleString()} 超過`;
    badgeEl.innerHTML = `
      <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/20 text-rose-400 text-xs font-bold border border-rose-500/40 validation-error-glow">
        <i data-lucide="alert-triangle" class="w-4 h-4"></i>
        <span>⚠ 金額不一致: 差額 ${diffText}</span>
      </div>
    `;
    notesText.innerHTML = `
      <span class="text-rose-400 font-semibold">差額警告:</span> 対局画面のポイント合計が0になっていないか、場代・飲食代の入力をご確認ください。（現在のポイント合計: ${totalPointsSum.toFixed(1)} pt）
    `;
  }

  lucide.createIcons();
}

// ----------------------------------------------------------------------------
// Settlement Input Handlers
// ----------------------------------------------------------------------------
// ----------------------------------------------------------------------------
// Settlement Input Handlers & Non-Destructive Live Recalculation
// ----------------------------------------------------------------------------

function updateSettlementCalculationsOnly(session, currentMatches, settlement) {
  const rate = parseFloat(settlement.rate) || 0;
  const tableFee = parseFloat(settlement.tableFee) || 0;
  const feeShare = Math.round(tableFee / 4);
  const playerIds = session.playerIds || ['', '', '', ''];

  playerIds.forEach((pid, seatIdx) => {
    const key = pid || seatIdx;
    let totalPoints = 0;
    currentMatches.forEach(m => {
      const rec = m.records.find(r => r.playerId === pid);
      if (rec && rec.score !== '' && rec.score !== null && rec.score !== undefined) {
        const s = parseFloat(rec.score);
        if (!isNaN(s)) totalPoints += s;
      }
    });
    totalPoints = Math.round(totalPoints * 10) / 10;

    const pData = settlement.players[pid] || { food: 0, paid: 0 };
    const food = parseFloat(pData.food) || 0;
    const paid = parseFloat(pData.paid) || 0;

    const gameProfit = Math.round(totalPoints * rate);
    const dueAmount = Math.round(feeShare + food - gameProfit);

    // Update profit text
    const profitEl = document.getElementById(`profit-display-${key}`);
    if (profitEl) {
      const profitSign = gameProfit > 0 ? '+' : '';
      const profitColor = gameProfit > 0 ? 'text-emerald-400' : gameProfit < 0 ? 'text-rose-400' : 'text-slate-300';
      profitEl.className = `font-mono-score text-sm font-bold ${profitColor}`;
      profitEl.textContent = `${profitSign}¥${gameProfit.toLocaleString()}`;
    }

    // Update due box container
    const dueBoxContainer = document.getElementById(`due-box-container-${key}`);
    if (dueBoxContainer) {
      dueBoxContainer.innerHTML = getDueBoxHtml(dueAmount, key);
    }

    // Update change display
    const changeDisplay = document.getElementById(`change-display-${key}`);
    if (changeDisplay) {
      changeDisplay.innerHTML = getPlayerChangeHtml(dueAmount, paid, key);
    }
  });

  // Update overall summary & integrity
  updateSettlementSummary(session, currentMatches, settlement);
  lucide.createIcons();
}

function handleRateChange(val) {
  const session = getCurrentSession();
  if (!session) return;
  const settlement = ensureSessionSettlement(session);
  settlement.rate = parseFloat(val) || 0;
  saveData();
  debounceSyncSession(session);

  const currentMatches = state.matches.filter(m => m.sessionId === session.id);
  updateSettlementCalculationsOnly(session, currentMatches, settlement);
}

function setQuickRate(rate) {
  const input = document.getElementById('settlement-rate-input');
  if (input) input.value = rate;
  handleRateChange(rate);
  showToast(`レートを 1pt＝${rate}円 に設定しました`, 'info');
}

function handleTableFeeChange(val) {
  const session = getCurrentSession();
  if (!session) return;
  const settlement = ensureSessionSettlement(session);
  settlement.tableFee = parseFloat(val) || 0;
  saveData();
  debounceSyncSession(session);

  const feePerPerson = Math.round((parseFloat(settlement.tableFee) || 0) / 4);
  const feeDisplay = document.getElementById('settlement-fee-per-person');
  if (feeDisplay) {
    feeDisplay.textContent = `1人あたり: ¥${feePerPerson.toLocaleString()}`;
  }

  const currentMatches = state.matches.filter(m => m.sessionId === session.id);
  updateSettlementCalculationsOnly(session, currentMatches, settlement);
}

function setQuickFee(fee) {
  const input = document.getElementById('settlement-table-fee-input');
  if (input) input.value = fee;
  handleTableFeeChange(fee);
  showToast(`場代を ¥${fee.toLocaleString()} に設定しました`, 'info');
}

function handlePlayerFoodChange(playerKey, val) {
  const session = getCurrentSession();
  if (!session) return;
  const settlement = ensureSessionSettlement(session);
  if (!settlement.players[playerKey]) {
    settlement.players[playerKey] = { food: 0, paid: 0 };
  }
  settlement.players[playerKey].food = parseFloat(val) || 0;
  saveData();
  debounceSyncSession(session);

  const currentMatches = state.matches.filter(m => m.sessionId === session.id);
  updateSettlementCalculationsOnly(session, currentMatches, settlement);
}

function handlePlayerPaidChange(playerKey, val) {
  const session = getCurrentSession();
  if (!session) return;
  const settlement = ensureSessionSettlement(session);
  if (!settlement.players[playerKey]) {
    settlement.players[playerKey] = { food: 0, paid: 0 };
  }
  settlement.players[playerKey].paid = parseFloat(val) || 0;
  saveData();
  debounceSyncSession(session);

  const currentMatches = state.matches.filter(m => m.sessionId === session.id);
  updateSettlementCalculationsOnly(session, currentMatches, settlement);
}

// ============================================================================
// TAB: 精算履歴一覧（Settlement History View）
// ============================================================================

function populateSettlementHistoryLocationFilter() {
  const filterSelect = document.getElementById('settlement-history-filter');
  if (!filterSelect) return;

  const currentValue = filterSelect.value || 'ALL';
  filterSelect.innerHTML = '<option value="ALL">すべての場所・卓（全期間）</option>';

  const locations = [...new Set(state.sessions.map(s => s.location).filter(Boolean))];
  locations.forEach(loc => {
    const opt = document.createElement('option');
    opt.value = loc;
    opt.textContent = loc;
    if (loc === currentValue) opt.selected = true;
    filterSelect.appendChild(opt);
  });
}

function renderSettlementHistoryView() {
  const tableBody = document.getElementById('settlement-history-table-body');
  const sessionContainer = document.getElementById('settlement-history-list-container');
  const emptyState = document.getElementById('settlement-history-empty-state');
  const filterSelect = document.getElementById('settlement-history-filter');
  const countBadge = document.getElementById('settlement-history-count-badge');
  const totalSessionsEl = document.getElementById('history-total-sessions');
  const totalVenueEl = document.getElementById('history-total-venue');
  const totalMatchesEl = document.getElementById('history-total-matches');
  const totalPlayersEl = document.getElementById('history-total-players');

  if (!tableBody) return;

  const selectedLocation = filterSelect ? filterSelect.value : 'ALL';

  // Filter sessions by selected location
  let filteredSessions = [...state.sessions];
  if (selectedLocation !== 'ALL') {
    filteredSessions = filteredSessions.filter(s => s.location === selectedLocation);
  }

  // Sort sessions by date descending
  filteredSessions.sort((a, b) => {
    if (b.date !== a.date) return b.date.localeCompare(a.date);
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });

  if (countBadge) countBadge.textContent = `${filteredSessions.length} セッション`;
  if (totalSessionsEl) totalSessionsEl.textContent = filteredSessions.length;

  if (filteredSessions.length === 0) {
    tableBody.innerHTML = '';
    if (sessionContainer) sessionContainer.innerHTML = '';
    if (emptyState) emptyState.classList.remove('hidden');
    if (totalVenueEl) totalVenueEl.textContent = '¥0';
    if (totalMatchesEl) totalMatchesEl.textContent = '0';
    if (totalPlayersEl) totalPlayersEl.textContent = '0';
    return;
  }
  if (emptyState) emptyState.classList.add('hidden');

  let grandTotalVenuePayment = 0;
  let grandTotalMatchesCount = 0;

  // Initialize aggregated stats per player
  const playerStatsMap = {};
  state.players.forEach(p => {
    playerStatsMap[p.id] = {
      id: p.id,
      name: p.name,
      sessionCount: 0,
      matchCount: 0,
      totalPoints: 0,   // 対戦結果(pt)合計
      gameProfit: 0,    // ① ゲーム損益合計
      expenseTotal: 0,  // ② 場代＋飲食代合計
      finalNet: 0       // ③ 総合計 (① - ②)
    };
  });

  // Calculate per session and aggregate into playerStatsMap
  filteredSessions.forEach(session => {
    const sessionMatches = state.matches.filter(m => m.sessionId === session.id);
    grandTotalMatchesCount += sessionMatches.length;

    const settlement = ensureSessionSettlement(session);
    const rate = parseFloat(settlement.rate) || 100;
    const tableFee = parseFloat(settlement.tableFee) || 0;
    const feeShare = Math.round(tableFee / 4);

    const playerIds = session.playerIds || ['', '', '', ''];
    let sessionTotalFood = 0;

    playerIds.forEach((pid, seatIdx) => {
      if (!pid) return;
      if (!playerStatsMap[pid]) {
        playerStatsMap[pid] = {
          id: pid,
          name: `不明(${pid})`,
          sessionCount: 0,
          matchCount: 0,
          totalPoints: 0,
          gameProfit: 0,
          expenseTotal: 0,
          finalNet: 0
        };
      }

      const pStat = playerStatsMap[pid];
      pStat.sessionCount++;

      // Session score sum
      let pScore = 0;
      let sessionMatchesPlayed = 0;
      sessionMatches.forEach(m => {
        const rec = m.records.find(r => r.playerId === pid);
        if (rec && rec.score !== '' && rec.score !== null && rec.score !== undefined) {
          const s = parseFloat(rec.score);
          if (!isNaN(s)) {
            pScore += s;
            sessionMatchesPlayed++;
          }
        }
      });
      pStat.matchCount += sessionMatchesPlayed;

      const pData = settlement.players[pid] || { food: 0, paid: 0 };
      const food = parseFloat(pData.food) || 0;
      sessionTotalFood += food;

      const gameProfit = Math.round(pScore * rate);
      const expense = feeShare + food;

      pStat.totalPoints += pScore;
      pStat.gameProfit += gameProfit;
      pStat.expenseTotal += expense;
    });

    const venueTotal = tableFee + sessionTotalFood;
    grandTotalVenuePayment += venueTotal;
  });

  // Compute finalNet and round points
  let statsList = Object.values(playerStatsMap).map(st => {
    const roundedPoints = Math.round(st.totalPoints * 10) / 10;
    const finalNet = st.gameProfit - st.expenseTotal;
    return {
      ...st,
      totalPoints: roundedPoints,
      finalNet: finalNet
    };
  });

  // Active players (participated in at least 1 match or session)
  const activePlayers = statsList.filter(st => st.sessionCount > 0 || st.matchCount > 0);
  if (totalPlayersEl) totalPlayersEl.textContent = activePlayers.length;

  // Sort statsList
  const sortCol = state.settlementHistorySort.column || 'finalNet';
  const sortDir = state.settlementHistorySort.direction === 'asc' ? 1 : -1;

  statsList.sort((a, b) => {
    // Players with 0 sessions/matches placed at bottom
    if (a.sessionCount === 0 && b.sessionCount > 0) return 1;
    if (b.sessionCount === 0 && a.sessionCount > 0) return -1;

    let valA = a[sortCol];
    let valB = b[sortCol];

    if (sortCol === 'name') {
      return sortDir * a.name.localeCompare(b.name, 'ja');
    }
    return (valA - valB) * sortDir;
  });

  // 1. Render Table Rows (Designated 5 columns)
  tableBody.innerHTML = '';
  statsList.forEach((st, idx) => {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-800/40 transition border-b border-slate-800/60';

    // Formattings
    const ptSign = st.totalPoints > 0 ? '+' : '';
    const ptColor = st.totalPoints > 0 ? 'text-emerald-400 font-bold' : st.totalPoints < 0 ? 'text-rose-400 font-bold' : 'text-slate-400';

    const profitSign = st.gameProfit > 0 ? '+' : '';
    const profitColor = st.gameProfit > 0 ? 'text-emerald-400 font-bold' : st.gameProfit < 0 ? 'text-rose-400 font-bold' : 'text-slate-400';

    const netSign = st.finalNet > 0 ? '+' : '';
    const netColor = st.finalNet > 0 ? 'text-emerald-400 font-black text-sm sm:text-base' : st.finalNet < 0 ? 'text-rose-400 font-black text-sm sm:text-base' : 'text-slate-300 font-bold';

    tr.innerHTML = `
      <td class="py-3 px-3 sm:px-4 font-medium text-slate-200 flex items-center gap-2">
        <span class="w-5 text-center text-xs text-slate-500 font-mono">${idx + 1}</span>
        <span class="font-sans font-semibold text-white">${escapeHtml(st.name)}</span>
        <span class="text-[10px] text-slate-500">(${st.sessionCount}卓/${st.matchCount}戦)</span>
      </td>
      <td class="py-3 px-3 sm:px-4 text-right ${ptColor}">
        ${ptSign}${st.totalPoints.toFixed(1)} pt
      </td>
      <td class="py-3 px-3 sm:px-4 text-right ${profitColor}">
        ${profitSign}¥${st.gameProfit.toLocaleString()}
      </td>
      <td class="py-3 px-3 sm:px-4 text-right text-slate-200">
        ¥${st.expenseTotal.toLocaleString()}
      </td>
      <td class="py-3 px-3 sm:px-4 text-right ${netColor}">
        ${netSign}¥${st.finalNet.toLocaleString()}
      </td>
    `;

    tableBody.appendChild(tr);
  });

  // 2. Render Collapsible Session-by-Session Breakdown Cards
  if (sessionContainer) {
    sessionContainer.innerHTML = '';
    filteredSessions.forEach(session => {
      const card = createSessionHistoryCardElement(session);
      sessionContainer.appendChild(card);
    });
  }

  // Update Summary numbers
  if (totalVenueEl) totalVenueEl.textContent = `¥${grandTotalVenuePayment.toLocaleString()}`;
  if (totalMatchesEl) totalMatchesEl.textContent = `${grandTotalMatchesCount}`;

  updateSettlementHistorySortIcons();
  lucide.createIcons();
}

function createSessionHistoryCardElement(session) {
  const sessionMatches = state.matches.filter(m => m.sessionId === session.id);
  const settlement = ensureSessionSettlement(session);
  const rate = parseFloat(settlement.rate) || 100;
  const tableFee = parseFloat(settlement.tableFee) || 0;
  const feeShare = Math.round(tableFee / 4);

  const playerIds = session.playerIds || ['', '', '', ''];
  let sessionTotalFood = 0;
  let sessionTotalDue = 0;

  const playerSummaries = playerIds.map((pid, seatIdx) => {
    const player = state.players.find(p => p.id === pid);
    const playerName = player ? player.name : `席${seatIdx + 1}(未設定)`;

    let totalPoints = 0;
    sessionMatches.forEach(m => {
      const rec = m.records.find(r => r.playerId === pid);
      if (rec && rec.score !== '' && rec.score !== null && rec.score !== undefined) {
        const s = parseFloat(rec.score);
        if (!isNaN(s)) totalPoints += s;
      }
    });
    totalPoints = Math.round(totalPoints * 10) / 10;

    const pData = settlement.players[pid] || { food: 0, paid: 0 };
    const food = parseFloat(pData.food) || 0;
    sessionTotalFood += food;

    const gameProfit = Math.round(totalPoints * rate);
    const dueAmount = Math.round(feeShare + food - gameProfit);
    sessionTotalDue += dueAmount;

    return { seatIdx, playerName, totalPoints, gameProfit, food, dueAmount };
  });

  const venueTotal = tableFee + sessionTotalFood;
  const diff = venueTotal - sessionTotalDue;
  const isConsistent = Math.abs(diff) < 2;

  const integrityBadgeHtml = isConsistent
    ? `<span class="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-semibold border border-emerald-500/30"><i data-lucide="check" class="w-3 h-3"></i>整合性OK</span>`
    : `<span class="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 font-semibold border border-rose-500/30"><i data-lucide="alert-triangle" class="w-3 h-3"></i>差額 ¥${Math.abs(diff).toLocaleString()}</span>`;

  const isActiveSession = session.id === state.currentSessionId;

  const card = document.createElement('div');
  card.className = `bg-dark-900 border ${isActiveSession ? 'border-brand-500/80 shadow-brand-500/10' : 'border-slate-700/60'} rounded-xl p-3.5 space-y-2.5`;

  let playersGridHtml = `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-1">`;
  playerSummaries.forEach(ps => {
    const ptSign = ps.totalPoints > 0 ? '+' : '';
    const ptColor = ps.totalPoints > 0 ? 'text-emerald-400 font-bold' : ps.totalPoints < 0 ? 'text-rose-400 font-bold' : 'text-slate-300';

    let dueBadgeHtml = '';
    if (ps.dueAmount > 0) {
      dueBadgeHtml = `<span class="text-[11px] font-bold text-rose-400 bg-rose-950/40 border border-rose-900/60 px-2 py-0.5 rounded font-mono-score">¥${ps.dueAmount.toLocaleString()} 支払</span>`;
    } else if (ps.dueAmount < 0) {
      dueBadgeHtml = `<span class="text-[11px] font-bold text-emerald-400 bg-emerald-950/40 border border-emerald-900/60 px-2 py-0.5 rounded font-mono-score">¥${Math.abs(ps.dueAmount).toLocaleString()} 受取</span>`;
    } else {
      dueBadgeHtml = `<span class="text-[11px] font-bold text-slate-400 bg-slate-800 px-2 py-0.5 rounded font-mono-score">¥0 (精算なし)</span>`;
    }

    playersGridHtml += `
      <div class="bg-dark-850 rounded-lg p-2 border-l-4 ${SEAT_BORDER_CLASSES[ps.seatIdx]} border border-slate-700/60 text-xs space-y-1">
        <div class="flex items-center justify-between">
          <span class="font-semibold text-slate-200 truncate">${escapeHtml(ps.playerName)}</span>
          <span class="font-mono-score ${ptColor}">${ptSign}${ps.totalPoints.toFixed(1)} pt</span>
        </div>
        <div class="flex items-center justify-between text-[10px] text-slate-400">
          <span>飲食: ¥${ps.food.toLocaleString()}</span>
          <span>損益: ${ps.gameProfit >= 0 ? '+' : ''}¥${ps.gameProfit.toLocaleString()}</span>
        </div>
        <div class="pt-0.5 flex items-center justify-between">
          <span class="text-[10px] text-slate-400 font-medium">最終精算:</span>
          ${dueBadgeHtml}
        </div>
      </div>
    `;
  });
  playersGridHtml += `</div>`;

  card.innerHTML = `
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-700/60 pb-2">
      <div class="flex items-center gap-2 flex-wrap">
        <span class="font-mono text-xs font-bold text-white">${session.date}</span>
        <span class="text-xs px-2 py-0.5 rounded bg-brand-500/20 text-brand-300 font-semibold">${escapeHtml(session.location)}</span>
        <span class="text-xs text-slate-400 font-mono">全${sessionMatches.length}戦</span>
        ${integrityBadgeHtml}
        ${isActiveSession ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">編集中</span>` : ''}
        <span class="text-xs text-slate-400">レート: <strong>1pt＝${rate}円</strong></span>
        <span class="text-xs text-slate-400">場代: <strong>¥${tableFee.toLocaleString()}</strong></span>
      </div>
      <button onclick="openSettlementSession('${session.id}')" class="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-brand-600 text-slate-200 hover:text-white text-xs font-semibold flex items-center gap-1 transition self-end sm:self-center">
        <i data-lucide="edit-3" class="w-3 h-3"></i>
        <span>この精算を開く</span>
      </button>
    </div>
    ${playersGridHtml}
  `;

  return card;
}

function sortSettlementHistory(column) {
  if (state.settlementHistorySort.column === column) {
    state.settlementHistorySort.direction = state.settlementHistorySort.direction === 'desc' ? 'asc' : 'desc';
  } else {
    state.settlementHistorySort.column = column;
    state.settlementHistorySort.direction = column === 'name' ? 'asc' : 'desc';
  }
  renderSettlementHistoryView();
}

function updateSettlementHistorySortIcons() {
  const columns = ['name', 'totalPoints', 'gameProfit', 'expenseTotal', 'finalNet'];
  columns.forEach(col => {
    const el = document.getElementById(`sh-sort-icon-${col}`);
    if (!el) return;
    if (state.settlementHistorySort.column === col) {
      el.textContent = state.settlementHistorySort.direction === 'asc' ? '▲' : '▼';
      el.className = 'text-[10px] text-brand-400 font-bold';
    } else {
      el.textContent = '↕';
      el.className = 'text-[10px] text-slate-500';
    }
  });
}

function toggleSessionBreakdownList() {
  const container = document.getElementById('settlement-history-list-container');
  const text = document.getElementById('toggle-breakdown-text');
  const icon = document.getElementById('toggle-breakdown-icon');
  if (!container) return;

  const isHidden = container.classList.contains('hidden');
  if (isHidden) {
    container.classList.remove('hidden');
    if (text) text.textContent = '内訳を閉じる';
    if (icon) icon.setAttribute('data-lucide', 'chevron-up');
  } else {
    container.classList.add('hidden');
    if (text) text.textContent = '内訳を表示する';
    if (icon) icon.setAttribute('data-lucide', 'chevron-down');
  }
  lucide.createIcons();
}

function openSettlementSession(sessionId) {
  if (!sessionId) return;
  state.currentSessionId = sessionId;
  saveData();
  renderSessionSelector();
  renderSessionView();
  switchTab('settlement');
  showToast('選択したセッションの精算画面を開きました', 'info');
}

// ============================================================================
// Scoring Rules Management & Calculation Engine (点数計算設定・自動計算)
// ============================================================================
function getDefaultScoringRulePresets() {
  return [
    {
      id: 'rule_default_10_20',
      name: '標準 10-20 (25000/30000)',
      isDefault: true,
      startingPoints: 25000,
      returnPoints: 30000,
      uma: [20, 10, -10, -20],
      rounding: 'goshanyuu',
      tieBreak: 'seat',
      inputUnit: 100,
      tobiEnabled: true,
      tobiPoints: 10,
      yakitoriEnabled: true,
      yakitoriPoints: 10,
      yakitoriDistribution: 'top',
      chipEnabled: true,
      startingChips: 20,
      chipPoints: 2
    },
    {
      id: 'rule_preset_10_30',
      name: '10-30 ワンスリー (25000/30000)',
      isDefault: false,
      startingPoints: 25000,
      returnPoints: 30000,
      uma: [30, 10, -10, -30],
      rounding: 'goshanyuu',
      tieBreak: 'seat',
      inputUnit: 100,
      tobiEnabled: true,
      tobiPoints: 10,
      yakitoriEnabled: true,
      yakitoriPoints: 10,
      yakitoriDistribution: 'top',
      chipEnabled: true,
      startingChips: 20,
      chipPoints: 2
    },
    {
      id: 'rule_preset_mleague',
      name: 'Mリーグルール (10-30・小数)',
      isDefault: false,
      startingPoints: 25000,
      returnPoints: 30000,
      uma: [30, 10, -10, -30],
      rounding: 'none',
      tieBreak: 'split',
      inputUnit: 100,
      tobiEnabled: false,
      tobiPoints: 0,
      yakitoriEnabled: false,
      yakitoriPoints: 0,
      yakitoriDistribution: 'top',
      chipEnabled: false,
      startingChips: 20,
      chipPoints: 2
    }
  ];
}

function ensureScoringRules() {
  if (!Array.isArray(state.scoringRules) || state.scoringRules.length === 0) {
    state.scoringRules = getDefaultScoringRulePresets();
    try {
      localStorage.setItem(STORAGE_KEYS.SCORING_RULES, JSON.stringify(state.scoringRules));
    } catch (e) {}
  }
  // Ensure exactly one default exists
  if (!state.scoringRules.some(r => r.isDefault)) {
    state.scoringRules[0].isDefault = true;
  }
}

function getDefaultScoringRule() {
  ensureScoringRules();
  return state.scoringRules.find(r => r.isDefault) || state.scoringRules[0];
}

function getScoringRuleById(ruleId) {
  ensureScoringRules();
  return state.scoringRules.find(r => r.id === ruleId) || getDefaultScoringRule();
}

function renderNextMatchRuleSelect() {
  const sel = document.getElementById('next-match-rule-select');
  if (!sel) return;
  ensureScoringRules();

  const currentVal = sel.value;
  const defaultRule = getDefaultScoringRule();
  const targetVal = (currentVal && state.scoringRules.some(r => r.id === currentVal))
    ? currentVal
    : defaultRule.id;

  sel.innerHTML = state.scoringRules.map(r => {
    const label = r.isDefault ? `★ ${r.name}` : r.name;
    return `<option value="${r.id}" ${r.id === targetVal ? 'selected' : ''}>${escapeHtml(label)}</option>`;
  }).join('');
}

function getRoundingLabel(rounding) {
  const map = {
    goshanyuu: '五捨六入',
    none: '小数第1位そのまま',
    round: '四捨五入',
    floor: '切り捨て'
  };
  return map[rounding] || rounding;
}

function getTieBreakLabel(tieBreak) {
  return tieBreak === 'split' ? '同点分け' : '席順優先';
}

function renderScoringRulesView() {
  const container = document.getElementById('scoring-rules-list');
  if (!container) return;
  ensureScoringRules();

  container.innerHTML = state.scoringRules.map(rule => {
    const oka = Math.round(((rule.returnPoints - rule.startingPoints) * 4) / 100) / 10;
    const okaSign = oka > 0 ? '+' : '';
    const umaText = (rule.uma || [0, 0, 0, 0]).map(v => (v > 0 ? `+${v}` : `${v}`)).join(' / ');
    const unitText = rule.inputUnit === 100 ? '100点単位 (325→32500)' : 'そのまま (32500)';
    const tobiText = rule.tobiEnabled ? `あり (${rule.tobiPoints}pt)` : 'なし';
    const yakitoriText = rule.yakitoriEnabled
      ? `あり (${rule.yakitoriPoints}pt・${rule.yakitoriDistribution === 'split' ? '非焼鳥で均等割' : 'トップ総取り'})`
      : 'なし';
    const chipText = rule.chipEnabled
      ? `あり (持ち${rule.startingChips ?? 20}枚 / 1枚=${rule.chipPoints ?? 2}pt)`
      : 'なし';

    return `
      <div class="bg-dark-800 border ${rule.isDefault ? 'border-brand-500/80 shadow-lg shadow-brand-500/10' : 'border-slate-700/70'} rounded-2xl p-4 space-y-3 transition">
        <div class="flex items-start justify-between gap-2 border-b border-slate-700/60 pb-2.5">
          <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <h3 class="text-sm sm:text-base font-bold text-white truncate">${escapeHtml(rule.name)}</h3>
              ${rule.isDefault
                ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-brand-500/20 text-brand-400 border border-brand-500/40 font-bold flex items-center gap-1"><i data-lucide="star" class="w-3 h-3"></i>デフォルト</span>`
                : ''}
            </div>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            ${!rule.isDefault ? `
              <button type="button" onclick="setDefaultScoringRule('${rule.id}')" title="デフォルトに設定" class="px-2 py-1 rounded-lg bg-slate-800 hover:bg-brand-600 text-slate-300 hover:text-white text-[11px] font-semibold transition">
                デフォルトにする
              </button>
            ` : ''}
            <button type="button" onclick="openScoringRuleModal('${rule.id}')" title="編集" class="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 transition">
              <i data-lucide="edit-2" class="w-3.5 h-3.5"></i>
            </button>
            <button type="button" onclick="duplicateScoringRule('${rule.id}')" title="複製" class="p-1.5 rounded-lg text-slate-400 hover:text-brand-400 hover:bg-slate-700 transition">
              <i data-lucide="copy" class="w-3.5 h-3.5"></i>
            </button>
            <button type="button" onclick="deleteScoringRule('${rule.id}')" title="削除" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-2 text-xs">
          <div class="bg-dark-900/70 rounded-xl p-2.5 border border-slate-800">
            <div class="text-[10px] text-slate-400">持ち点 / 返し点</div>
            <div class="font-mono font-bold text-slate-100 mt-0.5">${Number(rule.startingPoints).toLocaleString()} / ${Number(rule.returnPoints).toLocaleString()}</div>
            <div class="text-[10px] text-brand-400 font-mono">オカ: ${okaSign}${oka.toFixed(1)} pt</div>
          </div>
          <div class="bg-dark-900/70 rounded-xl p-2.5 border border-slate-800">
            <div class="text-[10px] text-slate-400">ウマ (1〜4位)</div>
            <div class="font-mono font-bold text-slate-100 mt-0.5">${umaText}</div>
            <div class="text-[10px] text-slate-400">${getRoundingLabel(rule.rounding)}・${getTieBreakLabel(rule.tieBreak)}</div>
          </div>
          <div class="bg-dark-900/70 rounded-xl p-2.5 border border-slate-800">
            <div class="text-[10px] text-rose-300">トビ賞</div>
            <div class="font-semibold text-slate-200 mt-0.5">${tobiText}</div>
          </div>
          <div class="bg-dark-900/70 rounded-xl p-2.5 border border-slate-800">
            <div class="text-[10px] text-amber-300">焼き鳥</div>
            <div class="font-semibold text-slate-200 mt-0.5">${yakitoriText}</div>
          </div>
          <div class="bg-dark-900/70 rounded-xl p-2.5 border border-slate-800 col-span-2">
            <div class="text-[10px] text-cyan-300">チップ（ご祝儀）</div>
            <div class="font-semibold text-slate-200 mt-0.5">${chipText}</div>
          </div>
        </div>
        <div class="text-[11px] text-slate-400 flex items-center justify-between pt-0.5">
          <span>素点入力単位: <strong class="text-slate-200">${unitText}</strong></span>
        </div>
      </div>
    `;
  }).join('');

  lucide.createIcons();
}

function openScoringRuleModal(ruleId = null) {
  const modal = document.getElementById('scoring-rule-modal');
  if (!modal) return;

  const existing = ruleId ? state.scoringRules.find(r => r.id === ruleId) : null;
  const titleEl = document.getElementById('rule-modal-title');
  if (titleEl) {
    titleEl.innerHTML = existing
      ? '<i data-lucide="edit-2" class="w-5 h-5 text-amber-400"></i>点数計算パターンの編集'
      : '<i data-lucide="plus-circle" class="w-5 h-5 text-brand-400"></i>新規点数計算パターンの追加';
  }

  document.getElementById('rule-edit-id').value = existing ? existing.id : '';
  document.getElementById('rule-name').value = existing ? existing.name : '';
  document.getElementById('rule-is-default').checked = existing ? !!existing.isDefault : false;
  document.getElementById('rule-starting-points').value = existing ? existing.startingPoints : 25000;
  document.getElementById('rule-return-points').value = existing ? existing.returnPoints : 30000;

  const uma = existing?.uma || [20, 10, -10, -20];
  document.getElementById('rule-uma-0').value = uma[0];
  document.getElementById('rule-uma-1').value = uma[1];
  document.getElementById('rule-uma-2').value = uma[2];
  document.getElementById('rule-uma-3').value = uma[3];

  document.getElementById('rule-rounding').value = existing?.rounding || 'goshanyuu';
  document.getElementById('rule-tiebreak').value = existing?.tieBreak || 'seat';
  document.getElementById('rule-input-unit').value = String(existing?.inputUnit || 100);

  document.getElementById('rule-tobi-enabled').checked = existing ? !!existing.tobiEnabled : true;
  document.getElementById('rule-tobi-points').value = existing ? (existing.tobiPoints ?? 10) : 10;

  document.getElementById('rule-yakitori-enabled').checked = existing ? !!existing.yakitoriEnabled : true;
  document.getElementById('rule-yakitori-points').value = existing ? (existing.yakitoriPoints ?? 10) : 10;
  document.getElementById('rule-yakitori-dist').value = existing?.yakitoriDistribution || 'top';

  document.getElementById('rule-chip-enabled').checked = existing ? !!existing.chipEnabled : true;
  document.getElementById('rule-starting-chips').value = existing ? (existing.startingChips ?? 20) : 20;
  document.getElementById('rule-chip-points').value = existing ? (existing.chipPoints ?? 2) : 2;

  updateRuleModalPreviews();
  modal.classList.remove('hidden');
  lucide.createIcons();
}

function closeScoringRuleModal() {
  const modal = document.getElementById('scoring-rule-modal');
  if (modal) modal.classList.add('hidden');
}

function setRulePointsPreset(type, val) {
  const el = document.getElementById(type === 'starting' ? 'rule-starting-points' : 'rule-return-points');
  if (el) el.value = val;
  updateRuleModalPreviews();
}

function setRuleChipPreset(type, val) {
  const el = document.getElementById(type === 'starting' ? 'rule-starting-chips' : 'rule-chip-points');
  if (el) el.value = val;
}

function setRuleUmaPreset(u0, u1, u2, u3) {
  document.getElementById('rule-uma-0').value = u0;
  document.getElementById('rule-uma-1').value = u1;
  document.getElementById('rule-uma-2').value = u2;
  document.getElementById('rule-uma-3').value = u3;
  updateRuleModalPreviews();
}

function updateRuleModalPreviews() {
  const startPts = parseFloat(document.getElementById('rule-starting-points')?.value) || 0;
  const retPts = parseFloat(document.getElementById('rule-return-points')?.value) || 0;
  const oka = Math.round(((retPts - startPts) * 4) / 100) / 10;
  const okaEl = document.getElementById('rule-oka-preview');
  if (okaEl) {
    const sign = oka > 0 ? '+' : '';
    okaEl.textContent = `オカ: ${sign}${oka.toFixed(1)} pt`;
  }

  const u0 = parseFloat(document.getElementById('rule-uma-0')?.value) || 0;
  const u1 = parseFloat(document.getElementById('rule-uma-1')?.value) || 0;
  const u2 = parseFloat(document.getElementById('rule-uma-2')?.value) || 0;
  const u3 = parseFloat(document.getElementById('rule-uma-3')?.value) || 0;
  const umaSum = Math.round((u0 + u1 + u2 + u3) * 10) / 10;
  const umaBadge = document.getElementById('rule-uma-sum-badge');
  if (umaBadge) {
    if (Math.abs(umaSum) < 0.001) {
      umaBadge.textContent = '合計: 0 (OK)';
      umaBadge.className = 'text-[11px] font-mono text-emerald-400 font-semibold';
    } else {
      umaBadge.textContent = `合計: ${umaSum > 0 ? '+' : ''}${umaSum} (0にしてください)`;
      umaBadge.className = 'text-[11px] font-mono text-rose-400 font-bold';
    }
  }

  const tobiEnabled = document.getElementById('rule-tobi-enabled')?.checked;
  const tobiOpt = document.getElementById('rule-tobi-options');
  if (tobiOpt) {
    tobiOpt.classList.toggle('opacity-40', !tobiEnabled);
    tobiOpt.classList.toggle('pointer-events-none', !tobiEnabled);
  }

  const yakitoriEnabled = document.getElementById('rule-yakitori-enabled')?.checked;
  const yakitoriOpt = document.getElementById('rule-yakitori-options');
  if (yakitoriOpt) {
    yakitoriOpt.classList.toggle('opacity-40', !yakitoriEnabled);
    yakitoriOpt.classList.toggle('pointer-events-none', !yakitoriEnabled);
  }

  const chipEnabled = document.getElementById('rule-chip-enabled')?.checked;
  const chipOpt = document.getElementById('rule-chip-options');
  if (chipOpt) {
    chipOpt.classList.toggle('opacity-40', !chipEnabled);
    chipOpt.classList.toggle('pointer-events-none', !chipEnabled);
  }
}

function handleSaveScoringRule(e) {
  e.preventDefault();

  const editId = document.getElementById('rule-edit-id').value;
  const name = document.getElementById('rule-name').value.trim();
  const isDefault = document.getElementById('rule-is-default').checked;
  const startingPoints = parseInt(document.getElementById('rule-starting-points').value, 10) || 25000;
  const returnPoints = parseInt(document.getElementById('rule-return-points').value, 10) || 30000;
  const uma = [
    parseFloat(document.getElementById('rule-uma-0').value) || 0,
    parseFloat(document.getElementById('rule-uma-1').value) || 0,
    parseFloat(document.getElementById('rule-uma-2').value) || 0,
    parseFloat(document.getElementById('rule-uma-3').value) || 0
  ];

  const umaSum = Math.round((uma[0] + uma[1] + uma[2] + uma[3]) * 10) / 10;
  if (Math.abs(umaSum) > 0.001) {
    showToast(`ウマの合計が ${umaSum} になっています。合計が 0 になるよう調整してください`, 'warning');
    return;
  }

  const rulePayload = {
    id: editId || ('rule_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4)),
    name: name || '名称未設定パターン',
    isDefault: isDefault,
    startingPoints,
    returnPoints,
    uma,
    rounding: document.getElementById('rule-rounding').value || 'goshanyuu',
    tieBreak: document.getElementById('rule-tiebreak').value || 'seat',
    inputUnit: parseInt(document.getElementById('rule-input-unit').value, 10) || 100,
    tobiEnabled: document.getElementById('rule-tobi-enabled').checked,
    tobiPoints: Math.max(0, parseFloat(document.getElementById('rule-tobi-points').value) || 0),
    yakitoriEnabled: document.getElementById('rule-yakitori-enabled').checked,
    yakitoriPoints: Math.max(0, parseFloat(document.getElementById('rule-yakitori-points').value) || 0),
    yakitoriDistribution: document.getElementById('rule-yakitori-dist').value || 'top',
    chipEnabled: document.getElementById('rule-chip-enabled').checked,
    startingChips: Math.max(0, parseInt(document.getElementById('rule-starting-chips').value, 10) || 0),
    chipPoints: Math.max(0, parseFloat(document.getElementById('rule-chip-points').value) || 0)
  };

  if (isDefault) {
    state.scoringRules.forEach(r => { r.isDefault = false; });
  }

  const idx = state.scoringRules.findIndex(r => r.id === rulePayload.id);
  if (idx >= 0) {
    state.scoringRules[idx] = rulePayload;
    showToast(`計算パターン「${rulePayload.name}」を更新しました`, 'success');
  } else {
    state.scoringRules.push(rulePayload);
    showToast(`計算パターン「${rulePayload.name}」を追加しました`, 'success');
  }

  ensureScoringRules();
  saveData();
  closeScoringRuleModal();
  renderScoringRulesView();
  renderNextMatchRuleSelect();
  renderSessionView();
  lucide.createIcons();
}

function setDefaultScoringRule(ruleId) {
  state.scoringRules.forEach(r => {
    r.isDefault = (r.id === ruleId);
  });
  saveData();
  renderScoringRulesView();
  renderNextMatchRuleSelect();
  const target = state.scoringRules.find(r => r.id === ruleId);
  showToast(`「${target?.name || ''}」をデフォルトに設定しました`, 'success');
}

function duplicateScoringRule(ruleId) {
  const src = state.scoringRules.find(r => r.id === ruleId);
  if (!src) return;
  const copy = {
    ...src,
    id: 'rule_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
    name: `${src.name} (コピー)`,
    isDefault: false,
    uma: [...(src.uma || [0, 0, 0, 0])]
  };
  state.scoringRules.push(copy);
  saveData();
  renderScoringRulesView();
  renderNextMatchRuleSelect();
  showToast(`「${copy.name}」を作成しました`, 'info');
}

function deleteScoringRule(ruleId) {
  if (state.scoringRules.length <= 1) {
    showToast('最低1つの計算パターンを残す必要があります', 'warning');
    return;
  }
  const target = state.scoringRules.find(r => r.id === ruleId);
  if (!target) return;
  if (!confirm(`計算パターン「${target.name}」を削除しますか？`)) return;

  state.scoringRules = state.scoringRules.filter(r => r.id !== ruleId);
  ensureScoringRules();
  saveData();
  renderScoringRulesView();
  renderNextMatchRuleSelect();
  renderSessionView();
  showToast(`計算パターン「${target.name}」を削除しました`, 'info');
}

// ----------------------------------------------------------------------------
// 素点 → 最終ポイント自動計算ロジック
// ----------------------------------------------------------------------------
function applyMahjongRounding(diffPoints, mode) {
  if (mode === 'none') {
    return Math.round((diffPoints / 1000) * 10) / 10;
  }
  if (mode === 'goshanyuu') {
    // 五捨六入（500以下切り捨て、600以上切り上げ）
    const sign = diffPoints >= 0 ? 1 : -1;
    const absVal = Math.abs(diffPoints);
    const thousands = Math.floor(absVal / 1000);
    const remainder = Math.round(absVal % 1000);
    const roundedAbs = remainder >= 600 ? thousands + 1 : thousands;
    return sign * roundedAbs;
  }
  if (mode === 'round') {
    const sign = diffPoints >= 0 ? 1 : -1;
    return sign * Math.round(Math.abs(diffPoints) / 1000);
  }
  if (mode === 'floor') {
    return Math.trunc(diffPoints / 1000);
  }
  return Math.round((diffPoints / 1000) * 10) / 10;
}

function calculateRawScoreValidation(match) {
  const rule = getScoringRuleById(match.ruleId);
  const unit = rule.inputUnit || 100;
  const expectedTotal = (rule.startingPoints || 25000) * 4;

  let rawSum = 0;
  let filledCount = 0;
  (match.records || []).forEach(r => {
    if (r.rawScore !== '' && r.rawScore !== null && r.rawScore !== undefined) {
      const num = parseFloat(r.rawScore);
      if (!isNaN(num)) {
        rawSum += num * unit;
        filledCount++;
      }
    }
  });

  rawSum = Math.round(rawSum);
  const diff = rawSum - expectedTotal;
  const isRawValid = filledCount === 4 && Math.abs(diff) < 1;
  return { rawSum, expectedTotal, diff, filledCount, isRawValid, unit };
}

function calculateChipValidation(match) {
  const rule = getScoringRuleById(match.ruleId);
  if (!match.isChipSettlement && !rule.chipEnabled) {
    return { hasAnyChip: false, isChipValid: true, diff: 0, chipSum: 0, expectedChips: 0 };
  }
  const startingChips = Number(rule.startingChips ?? 20);
  const expectedChips = startingChips * 4;
  let chipSum = 0;
  let filledCount = 0;

  (match.records || []).forEach(r => {
    if (r.chips !== '' && r.chips !== null && r.chips !== undefined) {
      const num = parseFloat(r.chips);
      if (!isNaN(num)) {
        chipSum += num;
        filledCount++;
      }
    }
  });

  const hasAnyChip = filledCount > 0;
  const diff = Math.round((chipSum - expectedChips) * 10) / 10;
  const isChipValid = !hasAnyChip || (filledCount === 4 && Math.abs(diff) < 0.001);
  return { hasAnyChip, isChipValid, diff, chipSum, expectedChips };
}

function calculateChipSettlementMatch(match) {
  if (!match || !match.isChipSettlement) return;
  const rule = getScoringRuleById(match.ruleId);
  const startChips = Number(rule.startingChips ?? 20);
  const chipPt = Number(rule.chipPoints ?? 2);

  (match.records || []).forEach(r => {
    r.rank = null;
    const cVal = parseFloat(r.chips);
    if (r.chips !== '' && r.chips !== null && r.chips !== undefined && !isNaN(cVal)) {
      const pt = Math.round((cVal - startChips) * chipPt * 10) / 10;
      r.score = pt.toFixed(1);
    } else {
      r.score = '';
    }
  });
}

function calculateMatchFromRawScores(match) {
  if (!match || match.inputMode !== 'raw') return;
  const rule = getScoringRuleById(match.ruleId);
  const unit = rule.inputUnit || 100;
  const startPts = Number(rule.startingPoints) || 25000;
  const retPts = Number(rule.returnPoints) || 30000;
  const oka = ((retPts - startPts) * 4) / 1000;
  const uma = rule.uma || [0, 0, 0, 0];

  const records = match.records || [];
  const entries = records.map((r, idx) => {
    const hasVal = r.rawScore !== '' && r.rawScore !== null && r.rawScore !== undefined && !isNaN(parseFloat(r.rawScore));
    return {
      record: r,
      seatOrder: getRecordSeat(r, idx),
      hasVal,
      rawPoints: hasVal ? Math.round(parseFloat(r.rawScore) * unit) : null
    };
  });

  const filledEntries = entries.filter(e => e.hasVal);
  if (filledEntries.length === 0) {
    records.forEach(r => { r.score = ''; });
    return;
  }

  // Determine ranks (tied scores prioritize upstream seat: 東=0 < 南=1 < 西=2 < 北=3)
  const hasManualRank = records.some(r => r.manualRank);
  let orderedEntries;
  if (hasManualRank) {
    orderedEntries = [...entries].sort((a, b) => {
      const rA = parseInt(a.record.rank, 10) || 99;
      const rB = parseInt(b.record.rank, 10) || 99;
      if (rA !== rB) return rA - rB;
      return a.seatOrder - b.seatOrder;
    });
  } else {
    orderedEntries = [...entries].sort((a, b) => {
      const vA = a.hasVal ? a.rawPoints : -99999999;
      const vB = b.hasVal ? b.rawPoints : -99999999;
      if (vB !== vA) return vB - vA;
      return a.seatOrder - b.seatOrder;
    });
    orderedEntries.forEach((item, pos) => {
      item.record.rank = pos + 1;
    });
  }

  // Assign base rounded score + oka + uma
  const calcMap = new Map();
  entries.forEach(e => {
    if (!e.hasVal) {
      calcMap.set(e.record, null);
    } else {
      const basePt = applyMahjongRounding(e.rawPoints - retPts, rule.rounding);
      calcMap.set(e.record, basePt);
    }
  });

  // Uma & Oka allocation (respect tieBreak: 'seat' vs 'split')
  if (rule.tieBreak === 'split' && !hasManualRank) {
    let i = 0;
    while (i < orderedEntries.length) {
      let j = i;
      while (
        j + 1 < orderedEntries.length &&
        orderedEntries[j + 1].hasVal === orderedEntries[i].hasVal &&
        orderedEntries[j + 1].rawPoints === orderedEntries[i].rawPoints
      ) {
        j++;
      }
      const groupSize = j - i + 1;
      let bonusSum = 0;
      for (let k = i; k <= j; k++) {
        bonusSum += (uma[k] || 0);
        if (k === 0) bonusSum += oka;
      }
      const sharedBonus = bonusSum / groupSize;
      for (let k = i; k <= j; k++) {
        const rec = orderedEntries[k].record;
        if (orderedEntries[k].hasVal) {
          calcMap.set(rec, calcMap.get(rec) + sharedBonus);
        }
      }
      i = j + 1;
    }
  } else {
    orderedEntries.forEach((item, pos) => {
      if (!item.hasVal) return;
      const bonus = (uma[pos] || 0) + (pos === 0 ? oka : 0);
      calcMap.set(item.record, calcMap.get(item.record) + bonus);
    });
  }

  // Rounding zero-sum adjustment (absorb rounding remainder into 1st place when all 4 raw scores sum to 4 * startingPoints)
  const rawCheck = calculateRawScoreValidation(match);
  if (rawCheck.isRawValid && orderedEntries.length > 0 && orderedEntries[0].hasVal) {
    let preBonusSum = 0;
    orderedEntries.forEach(item => {
      preBonusSum += (calcMap.get(item.record) || 0);
    });
    preBonusSum = Math.round(preBonusSum * 10) / 10;
    if (Math.abs(preBonusSum) > 0.001) {
      const topRec = orderedEntries[0].record;
      calcMap.set(topRec, calcMap.get(topRec) - preBonusSum);
    }
  }

  // Tobi bonus (トビ賞: 飛んだ人 -tobiPts、トバした人に +tobiPts × トビ人数分を配分)
  if (rule.tobiEnabled && rule.tobiPoints > 0) {
    const tobiPts = Number(rule.tobiPoints) || 0;
    const tobiEntries = entries.filter(e => e.hasVal && e.record.tobiRole === 'tobi');
    const tobashiEntries = entries.filter(e => e.hasVal && e.record.tobiRole === 'tobashi');

    tobiEntries.forEach(item => {
      calcMap.set(item.record, calcMap.get(item.record) - tobiPts);
    });

    if (tobashiEntries.length > 0) {
      const totalTobiPool = (tobiEntries.length > 0 ? tobiEntries.length : tobashiEntries.length) * tobiPts;
      const share = Math.round((totalTobiPool / tobashiEntries.length) * 10) / 10;
      tobashiEntries.forEach((item, idx) => {
        const add = (idx === 0)
          ? Math.round((totalTobiPool - share * (tobashiEntries.length - 1)) * 10) / 10
          : share;
        calcMap.set(item.record, calcMap.get(item.record) + add);
      });
    }
  }

  // Yakitori penalty (焼き鳥)
  if (rule.yakitoriEnabled && rule.yakitoriPoints > 0) {
    const yakiPts = Number(rule.yakitoriPoints) || 0;
    const yakiEntries = entries.filter(e => e.hasVal && e.record.isYakitori);
    const nonYakiEntries = entries.filter(e => e.hasVal && !e.record.isYakitori);

    if (yakiEntries.length > 0 && nonYakiEntries.length > 0) {
      const totalPool = yakiEntries.length * yakiPts;
      yakiEntries.forEach(item => {
        calcMap.set(item.record, calcMap.get(item.record) - yakiPts);
      });

      if (rule.yakitoriDistribution === 'split') {
        const share = Math.round((totalPool / nonYakiEntries.length) * 10) / 10;
        let distributed = 0;
        nonYakiEntries.forEach((item, idx) => {
          const add = (idx === 0)
            ? Math.round((totalPool - share * (nonYakiEntries.length - 1)) * 10) / 10
            : share;
          calcMap.set(item.record, calcMap.get(item.record) + add);
          distributed += add;
        });
      } else {
        // トップ総取り
        const topRec = orderedEntries[0].record;
        if (calcMap.get(topRec) !== null) {
          calcMap.set(topRec, calcMap.get(topRec) + totalPool);
        }
      }
    }
  }

  // Commit final score to each record
  entries.forEach(item => {
    const val = calcMap.get(item.record);
    if (val === null || val === undefined || isNaN(val)) {
      item.record.score = '';
    } else {
      const rounded = Math.round(val * 10) / 10;
      item.record.score = rounded.toFixed(1);
    }
  });
}




