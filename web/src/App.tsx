import { Fragment, useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import {
  API_ORIGIN,
  adminCancelSchedule,
  adminDeleteSchedule,
  adminDeleteAircraftModel,
  adminDeleteDispatch,
  adminDeleteFleetAircraft,
  adminUpdateFleetAircraft,
  adminUpdateAircraftModel,
  adminDeleteUser,
  adminLogin,
  adminUpdateUser,
  adminUpdateScheduleRoute,
  approveApplication,
  cancelDispatchSelection,
  cancelFlight,
  createAircraftModel,
  createFleetAircraft,
  createInvitationCode,
  createSchedule,
  claimSchedule,
  requestAircraftPositioning,
  requestAutoDispatch,
  devQqLogin,
  devQqRegister,
  getActiveFlights,
  getAdminMe,
  getApplications,
  getAuthConfig,
  getCoreStatus,
  getDispatches,
  getDispatchPackage,
  getMonitorLaunchInfo,
  getFlightSchedules,
  getFleetAircraft,
  getHealth,
  getAircraftModels,
  getInvitationCodes,
  getMe,
  getUsers,
  logout,
  qqLoginUrl,
  rejectApplication,
  refreshDispatchBriefing,
  selectDispatch,
  importSimbriefToDispatch,
  updateDispatchRoute,
  updateMyProfile
} from './api';
import LeafletFlightMap from './LeafletFlightMap';
import MonitoringSuite from './MonitoringSuite';
import './monitoring.css';
import type {
  ActiveFlight,
  AircraftModelRecord,
  AuthConfig,
  CoreSummary,
  CoreUser,
  DispatchBriefing,
  DispatchRecord,
  FlightScheduleRecord,
  FleetAircraftRecord,
  HealthPayload,
  InvitationCode,
  MembershipApplication
} from './types';

const SOCKET_ORIGIN = import.meta.env.VITE_SOCKET_URL || (import.meta.env.DEV ? API_ORIGIN : '/');
const USER_TOKEN_KEY = 'sky.skybridge.userToken';
const ADMIN_TOKEN_KEY = 'sky.skybridge.adminToken';

type PageKey = 'home' | 'schedule' | 'dispatch' | 'monitor' | 'monitoring-suite' | 'fleet' | 'profile' | 'usage' | 'admin-login' | 'admin-admission' | 'admin-members';

const pageLabels: Record<PageKey, string> = {
  home: '运行首页',
  schedule: '排班表',
  dispatch: '我的签派',
  monitor: '实时监控',
  'monitoring-suite': '个人档案',
  fleet: '机队信息',
  profile: '个人信息',
  usage: '使用说明',
  'admin-login': '管理员二次登录',
  'admin-admission': '准入审核',
  'admin-members': '成员管理'
};


function isSimbriefImported(dispatch?: DispatchRecord | null): boolean {
  if (!dispatch) return false;
  const source = String(dispatch.source || '').trim().toLowerCase();
  const generationMode = String(dispatch.briefing?.generation?.mode || '').trim().toLowerCase();
  const planningMode = String(dispatch.briefing?.planningMode || '').trim().toLowerCase();
  return source === 'simbrief' || source === 'simbrief-route-edited' || generationMode === 'simbrief-imported' || planningMode === 'simbrief-authoritative';
}

const phaseLabel: Record<string, string> = {
  PARKED: '停场',
  PUSHBACK: '推出',
  TAXI: '滑行',
  TAKEOFF: '起飞',
  CLIMB: '爬升',
  CRUISE: '巡航',
  DESCENT: '下降',
  APPROACH: '进近',
  LANDING: '着陆',
  ARRIVED: '到达',
  UNKNOWN: '未知'
};

const defaultFleetAircraft = {
  registration: '',
  aircraftModelCode: '',
  remarks: ''
};

const defaultAircraftModel = {
  code: '',
  manufacturer: '',
  name: '',
  category: 'airliner',
  icaoType: '',
  engineCount: 2,
  allowed: true,
  msfsAtcType: '',
  msfsAtcModel: '',
  msfsAliases: '',
  msfsTitlePatterns: ''
};

function aircraftModelToForm(model: AircraftModelRecord): typeof defaultAircraftModel {
  return {
    code: model.code || '',
    manufacturer: model.manufacturer || '',
    name: model.name || '',
    category: model.category || 'airliner',
    icaoType: model.icaoType || model.code || '',
    engineCount: Number.isFinite(model.engineCount || NaN) ? Number(model.engineCount) : 2,
    allowed: model.allowed !== false,
    msfsAtcType: model.msfsAtcType || '',
    msfsAtcModel: model.msfsAtcModel || '',
    msfsAliases: (model.msfsAliases || []).join('\n'),
    msfsTitlePatterns: (model.msfsTitlePatterns || []).join('\n')
  };
}

export default function App() {
  const [page, setPage] = useState<PageKey>(() => pageFromHash());
  const [token, setToken] = useState(() => localStorage.getItem(USER_TOKEN_KEY) || '');
  const [adminToken, setAdminToken] = useState(() => localStorage.getItem(ADMIN_TOKEN_KEY) || '');
  const [user, setUser] = useState<CoreUser | null>(null);
  const [adminUser, setAdminUser] = useState<CoreUser | null>(null);
  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [core, setCore] = useState<CoreSummary | null>(null);
  const [flights, setFlights] = useState<ActiveFlight[]>([]);
  const [dispatches, setDispatches] = useState<DispatchRecord[]>([]);
  const [schedules, setSchedules] = useState<FlightScheduleRecord[]>([]);
  const [fleetAircraft, setFleetAircraft] = useState<FleetAircraftRecord[]>([]);
  const [aircraftModels, setAircraftModels] = useState<AircraftModelRecord[]>([]);
  const [users, setUsers] = useState<CoreUser[]>([]);
  const [applications, setApplications] = useState<MembershipApplication[]>([]);
  const [invitationCodes, setInvitationCodes] = useState<InvitationCode[]>([]);
  const [selectedFlightId, setSelectedFlightId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authToken = params.get('auth_token');
    const authError = params.get('auth_error');
    if (authToken) {
      localStorage.setItem(USER_TOKEN_KEY, authToken);
      setToken(authToken);
      params.delete('auth_token');
      const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash || '#home'}`;
      window.history.replaceState({}, '', cleanUrl);
    }
    if (authError) {
      setError(authError);
      params.delete('auth_error');
      const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}#login`;
      window.history.replaceState({}, '', cleanUrl);
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => setPage(pageFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    getAuthConfig().then(setAuthConfig).catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadAuth() {
      setAuthLoading(true);
      if (!token) {
        setUser(null);
        setAuthLoading(false);
        return;
      }
      try {
        const result = await getMe(token);
        if (!cancelled) setUser(result.user);
      } catch {
        localStorage.removeItem(USER_TOKEN_KEY);
        if (!cancelled) {
          setToken('');
          setUser(null);
        }
      } finally {
        if (!cancelled) setAuthLoading(false);
      }
    }
    void loadAuth();
    return () => { cancelled = true; };
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    async function loadAdmin() {
      if (!adminToken) {
        setAdminUser(null);
        return;
      }
      try {
        const result = await getAdminMe(adminToken);
        if (!cancelled) setAdminUser(result.user);
      } catch {
        localStorage.removeItem(ADMIN_TOKEN_KEY);
        if (!cancelled) {
          setAdminToken('');
          setAdminUser(null);
        }
      }
    }
    void loadAdmin();
    return () => { cancelled = true; };
  }, [adminToken]);

  useEffect(() => {
    if (!user) return;
    void refreshAll();
    const socket = io(SOCKET_ORIGIN, { transports: ['websocket', 'polling'] });
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('snapshot', (payload: { flights: ActiveFlight[]; dispatches: DispatchRecord[]; core?: CoreSummary }) => {
      setFlights(payload.flights || []);
      if (Array.isArray(payload.dispatches)) setDispatches(payload.dispatches);
      if (payload.core) setCore(payload.core);
    });
    socket.on('flight:update', (flight: ActiveFlight) => {
      setFlights(current => upsert(current, flight, item => item.id));
    });
    socket.on('flight:remove', ({ id }: { id: string }) => {
      setFlights(current => current.filter(item => item.id !== id));
    });
    socket.on('dispatch:update', () => {
      getDispatches().then(payload => setDispatches(payload.dispatches)).catch(() => undefined);
      getFlightSchedules().then(payload => setSchedules(payload.schedules)).catch(() => undefined);
    });
    const timer = window.setInterval(() => {
      refreshRuntimeOnly().catch(() => undefined);
    }, 6000);
    return () => {
      socket.close();
      window.clearInterval(timer);
    };
  }, [user?.id]);

  useEffect(() => {
    if (adminUser) void refreshAdminData();
  }, [adminUser?.id]);

  useEffect(() => {
    if (user && adminUser && user.id !== adminUser.id) {
      localStorage.removeItem(ADMIN_TOKEN_KEY);
      setAdminToken('');
      setAdminUser(null);
      setInfo('已清理旧版独立管理员会话，请使用当前用户重新完成管理员二次登录。');
    }
  }, [user?.id, adminUser?.id]);

  const isActive = user?.status === 'ACTIVE';
  const isAdminMode = Boolean(adminUser && adminToken);
  const sortedFlights = useMemo(() => [...flights].sort((a, b) => a.callsign.localeCompare(b.callsign)), [flights]);
  const selectedFlight = useMemo(() => sortedFlights.find(f => f.id === selectedFlightId) || sortedFlights[0] || null, [selectedFlightId, sortedFlights]);

  async function refreshRuntimeOnly() {
    const [healthPayload, activePayload, corePayload] = await Promise.all([getHealth(), getActiveFlights(), getCoreStatus()]);
    setHealth(healthPayload);
    setFlights(activePayload.flights);
    setCore(corePayload);
  }

  async function refreshAll() {
    try {
      setError(null);
      const [healthPayload, activePayload, dispatchPayload, schedulePayload, corePayload, fleetPayload, userPayload] = await Promise.all([
        getHealth(),
        getActiveFlights(),
        getDispatches(),
        getFlightSchedules(),
        getCoreStatus(),
        getFleetAircraft(),
        getUsers()
      ]);
      setHealth(healthPayload);
      setFlights(activePayload.flights);
      setDispatches(dispatchPayload.dispatches);
      setSchedules(schedulePayload.schedules);
      setCore(corePayload);
      setFleetAircraft(fleetPayload.fleetAircraft);
      setUsers(userPayload.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : '刷新失败');
    }
  }

  async function refreshAdminData() {
    if (!adminToken) return;
    const [appPayload, codePayload, userPayload] = await Promise.all([
      getApplications(adminToken, 'PENDING'),
      getInvitationCodes(adminToken),
      getUsers()
    ]);
    setApplications(appPayload.applications);
    setInvitationCodes(codePayload.invitationCodes);
    setUsers(userPayload.users);
  }

  function navigate(next: PageKey) {
    window.location.hash = next;
    setPage(next);
  }

  async function handleLogout() {
    if (token) await logout(token).catch(() => undefined);
    localStorage.removeItem(USER_TOKEN_KEY);
    setToken('');
    setUser(null);
    setAdminToken('');
    setAdminUser(null);
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    window.location.hash = 'login';
  }

  if (authLoading) {
    return <LoadingScreen />;
  }

  if (!user || !token) {
    return (
      <LoginPage
        authConfig={authConfig}
        error={error}
        onDevLogin={async input => {
          const result = await devQqLogin(input);
          localStorage.setItem(USER_TOKEN_KEY, result.token);
          setToken(result.token);
          setUser(result.user);
          navigate('home');
        }}
        onDevRegister={async input => {
          const result = await devQqRegister(input);
          localStorage.setItem(USER_TOKEN_KEY, result.token);
          setToken(result.token);
          setUser(result.user);
          navigate('home');
        }}
      />
    );
  }

  return (
    <div className="app-shell">
      <Sidebar page={page} isActive={isActive} isAdminMode={isAdminMode} onNavigate={navigate} />
      <main className="main-panel">
        <Topbar
          page={page}
          user={user}
          adminUser={adminUser}
          connected={connected}
          onProfile={() => navigate('profile')}
          onAdminLogin={() => navigate('admin-login')}
          onLogout={handleLogout}
        />
        {(error || info) && (
          <div className={`message-line ${error ? 'message-error' : 'message-info'}`}>
            {error || info}
            <button type="button" onClick={() => { setError(null); setInfo(null); }}>×</button>
          </div>
        )}
        {page === 'home' && (
          <HomePage
            user={user}
            adminUser={adminUser}
            health={health}
            core={core}
            flights={flights}
            dispatches={dispatches}
            schedules={schedules}
            onNavigate={navigate}
          />
        )}
        {page === 'schedule' && (
          <SchedulePage
            token={token}
            adminToken={adminToken}
            isActive={isActive}
            isAdminMode={isAdminMode}
            schedules={schedules}
            onRefresh={refreshAll}
            onClaim={async (schedule, aircraftType) => {
              setError(null);
              const result = await claimSchedule(schedule.baseScheduleId || schedule.id, token, {
                occurrenceKey: schedule.occurrenceKey || schedule.id,
                plannedDepartureAt: schedule.plannedDepartureAt,
                plannedArrivalAt: schedule.plannedArrivalAt,
                aircraftType
              });
              setInfo(result.message || `已领取排班 ${result.dispatch.callsign}，请进入“我的签派”导入 SimBrief OFP`);
              await refreshAll();
              navigate('dispatch');
            }}
            onRequestPositioning={async (schedule, aircraftType) => {
              setError(null);
              const result = await requestAircraftPositioning(schedule.baseScheduleId || schedule.id, token, {
                occurrenceKey: schedule.occurrenceKey || schedule.id,
                plannedDepartureAt: schedule.plannedDepartureAt,
                plannedArrivalAt: schedule.plannedArrivalAt,
                aircraftType
              });
              setInfo(result.message || `已申请调度 ${result.assignedAircraftRegistration || ''}，请进入“我的签派”继续执行`);
              await refreshAll();
              navigate('dispatch');
            }}
            onAutoRequest={async input => {
              setError(null);
              const result = await requestAutoDispatch(token, input as any);
              setInfo(result.message || `已自动申请并领取单次签派 ${result.dispatch.callsign || result.dispatch.flightNumber}`);
              await refreshAll();
              navigate('dispatch');
            }}
            onCreate={async input => {
              if (!adminToken) return;
              const aircraftTypes = parseAircraftTypes(input.aircraftType);
              const body = aircraftTypes.length ? { ...input, aircraftType: aircraftTypes[0], aircraftTypes } : input;
              const result = await createSchedule(body as Record<string, unknown>, adminToken);
              const count = result.schedules?.length || result.dispatches?.length || 1;
              setInfo(count > 1 ? `已发布 ${count} 个排班计划` : `已发布排班 ${result.schedule.flightNumber}`);
              await refreshAll();
            }}
            onManualCancel={async (schedule, reason) => {
              if (!adminToken) return;
              await adminCancelSchedule(adminToken, schedule.baseScheduleId || schedule.id, reason || '管理员手动取消排班');
              setInfo(`已手动取消排班 ${schedule.flightNumber}`);
              await refreshAll();
            }}
            onDelete={async schedule => {
              if (!adminToken) return;
              await adminDeleteSchedule(adminToken, schedule.baseScheduleId || schedule.id);
              setInfo(`已删除排班表项 ${schedule.flightNumber}`);
              await refreshAll();
            }}
            onUpdateCompanyRoute={async (schedule, routeText) => {
              if (!adminToken) return;
              await adminUpdateScheduleRoute(adminToken, schedule.baseScheduleId || schedule.id, routeText);
              setInfo(`已更新 ${schedule.flightNumber} 公司航路`);
              await refreshAll();
            }}
          />
        )}
        {page === 'dispatch' && (
          <DispatchPage
            user={user}
            token={token}
            adminToken={adminToken}
            dispatches={dispatches}
            onRefresh={refreshAll}
            onCancelSelection={async dispatch => {
              await cancelDispatchSelection(dispatch.dbId || dispatch.id, token, adminToken || null);
              setInfo(`已取消 ${dispatch.callsign} 的领取`);
              await refreshAll();
            }}
            onUpdateRoute={async (dispatch, routeText) => {
              const result = await updateDispatchRoute(dispatch.dbId || dispatch.id, routeText, token, adminToken || null);
              setInfo(`已更新 ${result.dispatch.callsign} 航路`);
              await refreshAll();
              return result.dispatch;
            }}
          />
        )}
        {page === 'monitor' && (
          <MonitorPage
            flights={sortedFlights}
            selectedFlight={selectedFlight}
            onSelectFlight={flight => setSelectedFlightId(flight.id)}
            onCancel={async flight => {
              await cancelFlight(flight.id);
              setInfo(`已终止 ${flight.callsign} 的同步`);
              await refreshAll();
            }}
          />
        )}
        {page === 'monitoring-suite' && (
          <MonitoringSuite token={token} adminToken={adminToken || ''} isAdminMode={isAdminMode} user={user} />
        )}
        {page === 'fleet' && (
          <FleetPage
            adminToken={adminToken}
            isAdminMode={isAdminMode}
            fleetAircraft={fleetAircraft}
            aircraftModels={aircraftModels}
            onLoadModels={async () => {
              const payload = await getAircraftModels();
              setAircraftModels(payload.aircraftModels);
            }}
            onCreateModel={async input => {
              await createAircraftModel(input, adminToken);
              setInfo(`已保存机型 ${input.code}`);
              const [{ fleetAircraft }, { aircraftModels }] = await Promise.all([getFleetAircraft(), getAircraftModels()]);
              setFleetAircraft(fleetAircraft);
              setAircraftModels(aircraftModels);
            }}
            onUpdateModel={async (model, input) => {
              await adminUpdateAircraftModel(adminToken, model.id || model.code, input);
              setInfo(`已更新机型 ${input.code || model.code}`);
              const [{ fleetAircraft }, { aircraftModels }] = await Promise.all([getFleetAircraft(), getAircraftModels()]);
              setFleetAircraft(fleetAircraft);
              setAircraftModels(aircraftModels);
            }}
            onCreateFleet={async input => {
              await createFleetAircraft(input, adminToken);
              setInfo(`已保存飞机 ${input.registration}`);
              const [{ fleetAircraft }, { aircraftModels }] = await Promise.all([getFleetAircraft(), getAircraftModels()]);
              setFleetAircraft(fleetAircraft);
              setAircraftModels(aircraftModels);
            }}
            onUpdateFleet={async (aircraft, input) => {
              await adminUpdateFleetAircraft(adminToken, aircraft.id || aircraft.registration, input);
              setInfo(`已更新飞机 ${input.registration || aircraft.registration}`);
              const payload = await getFleetAircraft();
              setFleetAircraft(payload.fleetAircraft);
            }}
            onDeleteModel={async model => {
              await adminDeleteAircraftModel(adminToken, model.id || model.code);
              setInfo(`已删除机型 ${model.code}`);
              const [{ fleetAircraft }, { aircraftModels }] = await Promise.all([getFleetAircraft(), getAircraftModels()]);
              setFleetAircraft(fleetAircraft);
              setAircraftModels(aircraftModels);
            }}
            onDeleteFleet={async aircraft => {
              await adminDeleteFleetAircraft(adminToken, aircraft.id || aircraft.registration);
              setInfo(`已删除飞机 ${aircraft.registration}`);
              const payload = await getFleetAircraft();
              setFleetAircraft(payload.fleetAircraft);
            }}
          />
        )}
        {page === 'profile' && (
          <ProfilePage
            user={user}
            isAdminMode={isAdminMode}
            onSave={async input => {
              const result = await updateMyProfile(token, input);
              setUser(result.user);
              setInfo('个人信息已更新');
            }}
          />
        )}
        {page === 'usage' && <UsagePage isAdminMode={isAdminMode} />}
        {page === 'admin-login' && (
          <AdminLoginPage
            adminUser={adminUser}
            onLogin={async input => {
              const result = await adminLogin(input, token);
              localStorage.setItem(ADMIN_TOKEN_KEY, result.token);
              setAdminToken(result.token);
              setAdminUser(result.user);
              setUser(result.user);
              setInfo(result.boundAdminIdentity ? '管理员身份已绑定到当前登录用户，并已显示管理功能。' : '管理员二次登录成功，已显示管理功能。');
              navigate('home');
            }}
            onExit={() => {
              localStorage.removeItem(ADMIN_TOKEN_KEY);
              setAdminToken('');
              setAdminUser(null);
              setInfo('已退出管理员模式。');
              navigate('home');
            }}
          />
        )}
        {page === 'admin-admission' && isAdminMode && (
          <AdmissionAdminPage
            applications={applications}
            invitationCodes={invitationCodes}
            onRefresh={refreshAdminData}
            onApprove={async id => {
              await approveApplication(adminToken, id, '管理员通过');
              setInfo('已通过申请。');
              await refreshAdminData();
            }}
            onReject={async id => {
              await rejectApplication(adminToken, id, '暂不通过');
              setInfo('已驳回申请。');
              await refreshAdminData();
            }}
            onCreateCode={async input => {
              await createInvitationCode(adminToken, input);
              setInfo(`邀请码 ${input.code} 已保存。`);
              await refreshAdminData();
            }}
          />
        )}
        {page === 'admin-members' && isAdminMode && (
          <MembersAdminPage
            users={users}
            currentAdminUser={adminUser}
            onRefresh={async () => setUsers((await getUsers()).users)}
            onSave={async (member, input) => {
              await adminUpdateUser(adminToken, member.id, input);
              setInfo('成员信息已更新。');
              setUsers((await getUsers()).users);
            }}
            onDelete={async member => {
              await adminDeleteUser(adminToken, member.id);
              setInfo(`已删除成员 ${member.profile?.displayName || member.id}`);
              setUsers((await getUsers()).users);
            }}
          />
        )}
      </main>
    </div>
  );
}

function LoginPage({ authConfig, error, onDevLogin, onDevRegister }: {
  authConfig: AuthConfig | null;
  error: string | null;
  onDevLogin: (input: { openId: string; nickname?: string; qqNumber?: string }) => Promise<void>;
  onDevRegister: (input: { openId: string; nickname?: string; invitationCode: string; displayName?: string; qqNumber?: string; email?: string; department?: string }) => Promise<void>;
}) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [loginForm, setLoginForm] = useState({ openId: '', nickname: '' });
  const [registerForm, setRegisterForm] = useState({ openId: '', nickname: '', invitationCode: '', displayName: '', qqNumber: '', email: '', department: '' });
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  async function submitLogin() {
    setBusy(true);
    setLocalError(null);
    try { await onDevLogin(loginForm); }
    catch (err) { setLocalError(err instanceof Error ? err.message : '本地登录失败'); }
    finally { setBusy(false); }
  }

  async function submitRegister() {
    setBusy(true);
    setLocalError(null);
    try { await onDevRegister(registerForm); }
    catch (err) { setLocalError(err instanceof Error ? err.message : '本地注册失败'); }
    finally { setBusy(false); }
  }

  return (
    <div className="login-screen">
      <section className="login-card">
        <div className="brand-row center-brand">
          <img src="/skybridge-placeholder-tail.png" alt="Skybridge MSFS" />
          <div>
            <span>模拟飞行社区</span>
            <strong>模拟飞行运行中心</strong>
          </div>
        </div>
        <h1>进入社区运行平台</h1>
        {(error || localError) && <div className="login-error">{error || localError}</div>}

        <div className="auth-tabs">
          <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>登录</button>
          <button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')}>申请加入</button>
        </div>

        {authConfig?.devQqLoginEnabled ? (
          mode === 'login' ? (
            <form className="dev-login-box" onSubmit={async e => { e.preventDefault(); await submitLogin(); }}>
              <strong>本地测试登录</strong>
              <input value={loginForm.openId} onChange={e => setLoginForm({ ...loginForm, openId: e.target.value })} required
              placeholder="本地模拟 QQ 标识"
              aria-label="本地模拟 QQ 标识"
              title="本地模拟 QQ 标识"
              autoComplete="username"
              />
              <input value={loginForm.nickname} onChange={e => setLoginForm({ ...loginForm, nickname: e.target.value })}
              placeholder="昵称（可选）"
              aria-label="昵称（可选）"
              title="昵称（可选）"
              autoComplete="nickname"
              />
              <button type="submit" disabled={busy}>{busy ? '登录中…' : '登录'}</button>
            </form>
          ) : (
            <form className="dev-login-box" onSubmit={async e => { e.preventDefault(); await submitRegister(); }}>
              <strong>本地测试注册</strong>
              <input value={registerForm.openId} onChange={e => setRegisterForm({ ...registerForm, openId: e.target.value })} required
              placeholder="本地模拟 QQ 标识"
              aria-label="本地模拟 QQ 标识"
              title="本地模拟 QQ 标识"
              autoComplete="username"
              />
              <input value={registerForm.invitationCode} onChange={e => setRegisterForm({ ...registerForm, invitationCode: e.target.value.toUpperCase() })} required
              placeholder="邀请码"
              aria-label="邀请码"
              title="邀请码"
              autoComplete="off"
              />
              <input value={registerForm.displayName} onChange={e => setRegisterForm({ ...registerForm, displayName: e.target.value, nickname: e.target.value })} required
              placeholder="显示名称"
              aria-label="显示名称"
              title="显示名称"
              autoComplete="name"
              />
              <input value={registerForm.qqNumber} onChange={e => setRegisterForm({ ...registerForm, qqNumber: e.target.value })}
              placeholder="QQ 号（可选）"
              aria-label="QQ 号（可选）"
              title="QQ 号（可选）"
              inputMode="numeric"
              autoComplete="off"
              />
              <input value={registerForm.email} onChange={e => setRegisterForm({ ...registerForm, email: e.target.value })}
              placeholder="邮箱（可选）"
              aria-label="邮箱（可选）"
              title="邮箱（可选）"
              type="email"
              autoComplete="email"
              />
              <button type="submit" disabled={busy}>{busy ? '注册中…' : '提交入社申请并登录'}</button>
            </form>
          )
        ) : (
          <div className="dev-login-box">
            <strong>本地模拟登录未开启</strong>
          </div>
        )}

        <a className={`qq-login-button ${authConfig?.qqConfigured ? '' : 'disabled'}`} href={authConfig?.qqConfigured ? qqLoginUrl('home') : undefined}>
          QQ 登录（管理员审核）
        </a>
      </section>
    </div>
  );
}

function Sidebar({ page, isActive, isAdminMode, onNavigate }: { page: PageKey; isActive: boolean; isAdminMode: boolean; onNavigate: (page: PageKey) => void }) {
  const normalPages: Array<{ key: PageKey; label: string; disabled?: boolean }> = [
    { key: 'home', label: '运行首页' },
    { key: 'schedule', label: '排班表' },
    { key: 'dispatch', label: '我的签派' },
    { key: 'monitor', label: '实时监控' },
    { key: 'monitoring-suite', label: '个人档案' },
    { key: 'fleet', label: '机队信息' },
    { key: 'profile', label: '个人信息' },
    { key: 'usage', label: '使用说明' }
  ];
  const adminPages: Array<{ key: PageKey; label: string }> = [
    { key: 'admin-members', label: '成员管理' }
  ];
  return (
    <aside className="sidebar">
      <div className="brand-row">
        <img src="/skybridge-placeholder-tail.png" alt="Skybridge MSFS" />
        <div><span>Skybridge MSFS</span><strong>运行平台</strong></div>
      </div>
      <nav>
        {normalPages.map(item => (
          <button key={item.key} className={page === item.key ? 'active' : ''} disabled={item.disabled} onClick={() => onNavigate(item.key)}>{item.label}</button>
        ))}
      </nav>
      {isAdminMode && (
        <div className="admin-nav-group">
          <span>管理员功能</span>
          {adminPages.map(item => <button key={item.key} className={page === item.key ? 'active' : ''} onClick={() => onNavigate(item.key)}>{item.label}</button>)}
        </div>
      )}
    </aside>
  );
}

function useClockTimes() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const pad = (value: number) => String(value).padStart(2, '0');
  const utc = `${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())} UTC`;
  const beijingDate = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const beijing = `${pad(beijingDate.getUTCHours())}:${pad(beijingDate.getUTCMinutes())}:${pad(beijingDate.getUTCSeconds())} 北京`;
  return { utc, beijing };
}

function Topbar({ page, user, adminUser, connected, onProfile, onAdminLogin, onLogout }: { page: PageKey; user: CoreUser; adminUser: CoreUser | null; connected: boolean; onProfile: () => void; onAdminLogin: () => void; onLogout: () => void }) {
  const clock = useClockTimes();
  return (
    <header className="topbar">
      <div>
        <p className="eyebrow">模拟飞行社区</p>
        <h1>{pageLabels[page]}</h1>
      </div>
      <div className="top-actions">
        <div className="clock-strip"><span>{clock.utc}</span><span>{clock.beijing}</span></div>
        <span className={`status-pill ${connected ? 'online' : ''}`}>{connected ? '实时连接' : '离线/轮询'}</span>
        {adminUser ? <span className="admin-badge">管理员模式：{adminUser.profile?.displayName || '管理员'}</span> : <button type="button" className="ghost-button" onClick={onAdminLogin}>管理员登录</button>}
        <button type="button" className="avatar-button" onClick={onProfile} title="个人信息"><Avatar user={user} /></button>
        <button type="button" className="ghost-button" onClick={onLogout}>退出</button>
      </div>
    </header>
  );
}

function HomePage({ user, adminUser, health, core, flights, dispatches, schedules, onNavigate }: {
  user: CoreUser;
  adminUser: CoreUser | null;
  health: HealthPayload | null;
  core: CoreSummary | null;
  flights: ActiveFlight[];
  dispatches: DispatchRecord[];
  schedules: FlightScheduleRecord[];
  onNavigate: (page: PageKey) => void;
}) {
  return (
    <div className="page-stack">
      <section className="hero-panel">
        <div>
          <p className="eyebrow">模拟飞行运行中心</p>
          <h2>{`欢迎回来，${user.profile?.displayName || 'SKY 成员'}`}</h2>
        </div>
        <div className="hero-actions">
          <button type="button" onClick={() => onNavigate('schedule')}>查看排班表</button>
          <button type="button" onClick={() => onNavigate('dispatch')}>我的签派</button>
          <button type="button" onClick={() => onNavigate('monitor')}>查看实时监控</button>
          <button type="button" onClick={() => onNavigate('fleet')}>查看机队信息</button>
          {!adminUser && <button type="button" className="ghost-button" onClick={() => onNavigate('admin-login')}>管理员二次登录</button>}
        </div>
      </section>
      <section className="stat-grid">
        <MetricCard label="活动航班" value={flights.length} hint="ACARS 当前在线" />
        <MetricCard label="排班表项" value={schedules.length} hint="可查询/领取" />
        <MetricCard
          label="我的/全部签派"
          value={dispatches.filter((dispatch: any) => {
            const status = String(dispatch?.status || '').toUpperCase();
            return dispatch?.userId === user.id && !['CANCELLED', 'CANCELED', 'DELETED', 'EXPIRED'].includes(status);
          }).length}
          hint="当前账号已领取"
        />
        <MetricCard label="成员" value={core?.counts.users ?? 0} hint="数据库用户" />
        <MetricCard label="数据库" value={health?.database?.connected ? '已连接' : '未连接'} hint={health?.database?.provider || 'unknown'} />
      </section>
    </div>
  );
}

function UsagePage({ isAdminMode }: { isAdminMode: boolean }) {
  return (
    <section className="usage-content content-card">
      <h2>使用说明</h2>
      <article>
        <h3>运行首页</h3>
        <p>首页展示平台概览、活动航班、排班、签派、成员和数据库状态。普通成员登录后从这里进入排班表、我的签派、实时监控和机队信息。</p>
      </article>
      <article>
        <h3>排班表</h3>
        <p>排班分为周计划签派和单次签派。周计划按 UTC 周循环展开，单次签派只对应一次具体航班。排班表可按起飞机场、当天航班和本周所有航班筛选。</p>
        <p>管理员发布排班时维护公司航路。公司航路用于未订阅 Navigraph 或 SimBrief 航路报错的成员复制使用。导入 SimBrief OFP 后，本次签派航路以 SimBrief 为准。</p>
        <p>排班超过计划出发后的领取窗口会自动过期；当前阶段尚未接入完整监控，已领取签派超过计划进港 12 小时后会自动释放。</p>
      </article>
      <article>
        <h3>我的签派</h3>
        <p>飞行员领取排班后在本页查看自己的签派。正式燃油、载荷、ZFW、TOW、LDW、OFP 和 navlog 风温均来自通过校验的 SimBrief latest OFP。</p>
        <p>SimBrief 导入会校验起飞机场、到达机场和机型；计划出发时间与网站排班时间误差不超过 1 小时时，以网站排班时间为准。飞行员可以手动编辑航路。</p>
      </article>
      <article>
        <h3>实时监控</h3>
        <p>实时监控显示 ACARS 或测试客户端上传的在线航班。地图不会随航班更新强制缩放，航班表支持点击查看单机详情。</p>
      </article>
      <article>
        <h3>机队信息</h3>
        <p>普通成员可查看机队和机型。管理员二次登录后可维护机型和飞机编号。</p>
      </article>
      <article>
        <h3>个人信息</h3>
        <p>成员可维护显示名称、头像 URL、邮箱、QQ 号、部门/小组和简介；状态、等级和授权由管理员维护。</p>
      </article>
      <article>
        <h3>管理员功能</h3>
        <p>管理员二次登录后可进行成员管理、准入审核、邀请码管理、排班发布、公司航路更新、排班取消和测试数据删除。真实运行取消优先使用手动取消，测试清理可使用删除。</p>
        {!isAdminMode && <p>当前未开启管理员模式。</p>}
      </article>
      <article>
        <h3>开发与部署</h3>
        <p>本地开发使用 React/Vite、Node/Express、Prisma 和 PostgreSQL。常用重建命令为 npm install、npm run db:generate、npm run db:push、npm run build、npm run dev。</p>
        <p>正式部署前应关闭 DEV_QQ_LOGIN_ENABLED，配置真实 QQ OAuth、HTTPS、服务器数据库、systemd 和反向代理。生产环境建议恢复历史链路保护，谨慎使用强制删除。</p>
      </article>
    </section>
  );
}

function AdmissionApplyCard({ user, onSubmit }: { user: CoreUser; onSubmit: (input: { invitationCode: string; displayName?: string; qqNumber?: string; department?: string; applicantNote?: string }) => Promise<void> }) {
  const [form, setForm] = useState({ invitationCode: '', displayName: user.profile?.displayName || '', qqNumber: user.profile?.qqNumber || '', department: user.profile?.department || '', applicantNote: '' });
  const [busy, setBusy] = useState(false);
  return (
    <section className="content-card highlighted-card">
      <h3>社区准入申请</h3>
      <form className="form-grid" onSubmit={async e => { e.preventDefault(); setBusy(true); try { await onSubmit(form); } finally { setBusy(false); } }}>
        <label>邀请码<input value={form.invitationCode} onChange={e => setForm({ ...form, invitationCode: e.target.value })} required /></label>
        <label>显示名称<input value={form.displayName} onChange={e => setForm({ ...form, displayName: e.target.value })} /></label>
        <label>QQ 号<input value={form.qqNumber || ''} onChange={e => setForm({ ...form, qqNumber: e.target.value })} /></label>
        <label>部门/备注<input value={form.department || ''} onChange={e => setForm({ ...form, department: e.target.value })} /></label>
        <label className="wide">申请说明<textarea value={form.applicantNote} onChange={e => setForm({ ...form, applicantNote: e.target.value })} /></label>
        <button type="submit" disabled={busy}>{busy ? '提交中…' : '提交准入申请'}</button>
      </form>
    </section>
  );
}

function SchedulePage({ token, adminToken, isActive, isAdminMode, schedules, onRefresh, onClaim, onRequestPositioning, onAutoRequest, onCreate, onManualCancel, onDelete, onUpdateCompanyRoute }: {
  token: string;
  adminToken: string;
  isActive: boolean;
  isAdminMode: boolean;
  schedules: FlightScheduleRecord[];
  onRefresh: () => Promise<void>;
  onClaim: (schedule: FlightScheduleRecord, aircraftType: string) => Promise<void>;
  onRequestPositioning: (schedule: FlightScheduleRecord, aircraftType: string) => Promise<void>;
  onAutoRequest: (input: { flightNumber?: string; dep: string; arr: string; aircraftType: string; plannedDepartureAt: string; plannedArrivalAt?: string; routeText?: string; remarks?: string }) => Promise<void>;
  onCreate: (input: Record<string, unknown>) => Promise<void>;
  onManualCancel: (schedule: FlightScheduleRecord, reason: string) => Promise<void>;
  onDelete: (schedule: FlightScheduleRecord) => Promise<void>;
  onUpdateCompanyRoute: (schedule: FlightScheduleRecord, routeText: string) => Promise<void>;
}) {
  const [depFilter, setDepFilter] = useState('');
  const [timeScope, setTimeScope] = useState<'today' | 'week'>('week');
  const [scheduleBucket, setScheduleBucket] = useState<'weekly' | 'single'>('weekly');
  const [form, setForm] = useState<any>({
    scheduleType: 'WEEKLY',
    flightNumber: '',
    dep: '',
    arr: '',
    aircraftType: '',
    routeText: '',
    plannedDepartureAt: '',
    plannedArrivalAt: '',
    daysOfWeek: [],
    departureTime: '',
    arrivalTime: '',
    returnEnabled: false,
    returnFlightNumber: '',
    returnDaysOfWeek: [],
    returnDepartureTime: '',
    returnArrivalTime: '',
    returnPlannedDepartureAt: '',
    returnPlannedArrivalAt: '',
    returnRouteText: '',
    cancelAfterMinutes: 120,
    remarks: ''
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [claimAircraftTypes, setClaimAircraftTypes] = useState<Record<string, string>>({});
  const [autoForm, setAutoForm] = useState({
    flightNumber: '',
    dep: '',
    arr: '',
    aircraftType: '',
    plannedDepartureAt: defaultAutoDateTime(30),
    plannedArrivalAt: defaultAutoDateTime(120),
    routeText: 'DCT',
    remarks: ''
  });
  const departures = Array.from(new Set(schedules.map(s => s.dep).filter(Boolean))).sort();
  const visibleSchedules = schedules
    .filter(schedule => scheduleBucket === 'weekly' ? isWeeklySchedule(schedule) : !isWeeklySchedule(schedule))
    .filter(schedule => timeScope === 'today' ? isUtcToday(schedule.plannedDepartureAt) : isInCurrentUtcWeek(schedule.plannedDepartureAt))
    .filter(schedule => !depFilter || schedule.dep === depFilter.toUpperCase())
    .sort((a, b) => new Date(a.plannedDepartureAt || 0).getTime() - new Date(b.plannedDepartureAt || 0).getTime());

  function selectedAircraftTypeFor(schedule: FlightScheduleRecord) {
    const key = schedule.occurrenceKey || schedule.id;
    const choices = scheduleAircraftChoices(schedule);
    return claimAircraftTypes[key] || choices[0] || '';
  }

  async function handleClaim(schedule: FlightScheduleRecord) {
    const key = schedule.occurrenceKey || schedule.id;
    const aircraftType = selectedAircraftTypeFor(schedule);
    if (!aircraftType) { window.alert('请先选择本次领取要使用的机型。'); return; }
    setBusy(key);
    try {
      await onClaim(schedule, aircraftType);
    } catch (error) {
      const message = error instanceof Error ? error.message : '领取排班失败。';
      const canPosition = /没有可用|没有.*飞机|出发地/.test(message);
      if (canPosition && window.confirm(`${message}

是否申请调度一架未绑定签派的 ${aircraftType} 飞机到本次出发机场？`)) {
        try {
          await onRequestPositioning(schedule, aircraftType);
        } catch (positioningError) {
          window.alert(positioningError instanceof Error ? positioningError.message : '申请调度飞机失败。');
        }
      } else {
        window.alert(message);
      }
    } finally { setBusy(null); }
  }

  async function handleAutoRequest() {
    const aircraftTypes = parseAircraftTypes(autoForm.aircraftType);
    if (aircraftTypes.length !== 1) { window.alert('自动申请仅限一种机型，请只填写一个机型代码。'); return; }
    setBusy('auto-request');
    try {
      await onAutoRequest({ ...autoForm, aircraftType: aircraftTypes[0] });
      setAutoForm({ ...autoForm, flightNumber: '', routeText: 'DCT', remarks: '', plannedDepartureAt: defaultAutoDateTime(30), plannedArrivalAt: defaultAutoDateTime(120) });
    } catch (error) {
      window.alert(error instanceof Error ? error.message : '自动申请单次签派失败。');
    } finally { setBusy(null); }
  }

  async function handleManualCancelSchedule(schedule: FlightScheduleRecord) {
    const label = isWeeklySchedule(schedule) ? '周计划' : '单次排班';
    const reason = window.prompt(`请输入手动取消 ${schedule.flightNumber} ${label} 的原因：`, '管理员手动取消排班');
    if (reason === null) return;
    setBusy(`cancel-${schedule.baseScheduleId || schedule.id}`);
    try { await onManualCancel(schedule, reason.trim() || '管理员手动取消排班'); }
    finally { setBusy(null); }
  }

  async function handleDeleteSchedule(schedule: FlightScheduleRecord) {
    const label = isWeeklySchedule(schedule) ? '周计划模板' : '单次排班表项';
    const confirmed = window.confirm(`确认永久删除 ${schedule.flightNumber} 的${label}？\n\n删除用于测试数据清理或误发布。真实运行取消请优先使用“手动取消”。`);
    if (!confirmed) return;
    setBusy(`delete-${schedule.baseScheduleId || schedule.id}`);
    try { await onDelete(schedule); }
    finally { setBusy(null); }
  }

  async function handleUpdateCompanyRoute(schedule: FlightScheduleRecord) {
    const currentRoute = schedule.route?.routeText || schedule.dispatches?.[0]?.route || '';
    const routeText = window.prompt(`更新 ${schedule.flightNumber} 的公司航路。该航路会显示在排班表，供未订阅 Navigraph 的成员复制到 SimBrief；任何时候导入 SimBrief OFP 都会覆盖本次签派航路。`, currentRoute);
    if (routeText === null) return;
    const cleaned = routeText.trim().toUpperCase();
    if (!cleaned) return;
    setBusy(`route-${schedule.baseScheduleId || schedule.id}`);
    try { await onUpdateCompanyRoute(schedule, cleaned); }
    finally { setBusy(null); }
  }

  const toggleDay = (field: 'daysOfWeek' | 'returnDaysOfWeek', day: number, checked: boolean) => {
    const selectedDays: number[] = form[field] || [];
    setForm({ ...form, [field]: checked ? [...selectedDays, day].sort() : selectedDays.filter(item => item !== day) });
  };

  return (
    <div className="page-stack">
      <section className="content-card dispatch-hero-card">
        <div>
          <div className="section-title-row"><h2>排班表</h2><button type="button" className="ghost-button" onClick={onRefresh}>刷新</button></div>
        </div>
        <div className="dispatch-metrics">
          <MetricCard label="可领取" value={visibleSchedules.filter(isScheduleClaimable).length} hint="当前视图" />
          <MetricCard label="周计划" value={schedules.filter(isWeeklySchedule).length} hint="本周展开" />
          <MetricCard label="单次" value={schedules.filter(s => !isWeeklySchedule(s)).length} hint="一次性排班" />
        </div>
      </section>

      <section className="content-card">
        <div className="section-title-row"><h3>时刻表查询</h3></div>
        <div className="timetable-tabs">
          <button type="button" className={scheduleBucket === 'weekly' ? 'active' : ''} onClick={() => setScheduleBucket('weekly')}>周计划签派</button>
          <button type="button" className={scheduleBucket === 'single' ? 'active' : ''} onClick={() => setScheduleBucket('single')}>单次签派</button>
          <button type="button" className={timeScope === 'week' ? 'active' : ''} onClick={() => setTimeScope('week')}>本周所有航班</button>
          <button type="button" className={timeScope === 'today' ? 'active' : ''} onClick={() => setTimeScope('today')}>当天航班</button>
        </div>
        <div className="timetable-filters">
          <label>起飞机场
            <select value={depFilter} onChange={e => setDepFilter(e.target.value)}>
              <option value="">全部出发地</option>
              {departures.map(dep => <option key={dep} value={dep}>{dep}</option>)}
            </select>
          </label>
          <input value={depFilter} onChange={e => setDepFilter(e.target.value.toUpperCase())} placeholder="ICAO，例如 ZSNJ" />
          <button type="button" className="ghost-button" onClick={() => setDepFilter('')}>清除</button>
        </div>
        <div className="table-wrap dispatch-table-wrap">
          <table>
            <thead><tr><th>类型/航班号</th><th>UTC 时刻</th><th>航线</th><th>机型</th><th>状态</th><th>飞行员</th><th>操作</th></tr></thead>
            <tbody>
              {visibleSchedules.map(schedule => {
                const claimable = isScheduleClaimable(schedule);
                const primaryDispatch = schedule.dispatches?.[0];
                const busyKey = schedule.occurrenceKey || schedule.id;
                const aircraftChoices = scheduleAircraftChoices(schedule);
                const selectedAircraftType = selectedAircraftTypeFor(schedule);
                return (
                  <tr key={busyKey}>
                    <td><strong>{schedule.flightNumber}</strong><small>{isWeeklySchedule(schedule) ? '周计划' : '单次'} · {weekDayName(schedule.plannedDepartureAt)}</small></td>
                    <td>{formatUtcDateTime(schedule.plannedDepartureAt)}<br /><small>到达 {formatUtcDateTime(schedule.plannedArrivalAt)}</small></td>
                    <td>{schedule.dep} → {schedule.arr}<br /><small><strong>公司航路：</strong>{schedule.route?.routeText || primaryDispatch?.route || '暂未维护，请用 SimBrief 自行规划'}</small></td>
                    <td>{aircraftChoices.join(' / ') || '未指定'}</td>
                    <td><StatusLabel value={schedule.status || 'PUBLISHED'} /></td>
                    <td>{schedule.assignedUser?.profile?.displayName || (schedule.assignedUserId ? '已领取' : '未领取')}</td>
                    <td>
                      <div className="table-actions">
                        {aircraftChoices.length > 1 ? <select className="inline-select" value={selectedAircraftType} disabled={!claimable} onChange={e => setClaimAircraftTypes({ ...claimAircraftTypes, [busyKey]: e.target.value })}>{aircraftChoices.map(code => <option key={code} value={code}>{code}</option>)}</select> : <span className="inline-aircraft-choice">{selectedAircraftType || '-'}</span>}
                        <button type="button" disabled={!token || !isActive || !claimable || busy === busyKey || !selectedAircraftType} onClick={() => void handleClaim(schedule)}>{claimable ? '领取排班' : '不可领取'}</button>
                        {isAdminMode && <button type="button" className="ghost-button" disabled={!adminToken || busy === `route-${schedule.baseScheduleId || schedule.id}`} onClick={() => void handleUpdateCompanyRoute(schedule)}>更新航路</button>}
                        {isAdminMode && <button type="button" className="ghost-button" disabled={!adminToken || busy === `cancel-${schedule.baseScheduleId || schedule.id}`} onClick={() => void handleManualCancelSchedule(schedule)}>手动取消</button>}
                        {isAdminMode && <button type="button" className="danger-button" disabled={!adminToken || busy === `delete-${schedule.baseScheduleId || schedule.id}`} onClick={() => void handleDeleteSchedule(schedule)}>删除</button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {visibleSchedules.length === 0 && <tr><td colSpan={7}>没有符合条件的排班。</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="content-card">
        <h3>自动申请单次签派</h3>
        <form className="form-grid" onSubmit={async e => { e.preventDefault(); await handleAutoRequest(); }}>
          <label>航班号<input value={autoForm.flightNumber} onChange={e => setAutoForm({ ...autoForm, flightNumber: e.target.value.toUpperCase() })} /></label>
          <label>出发机场<input value={autoForm.dep} onChange={e => setAutoForm({ ...autoForm, dep: e.target.value.toUpperCase() })} required /></label>
          <label>到达机场<input value={autoForm.arr} onChange={e => setAutoForm({ ...autoForm, arr: e.target.value.toUpperCase() })} required /></label>
          <label>机型<input value={autoForm.aircraftType} onChange={e => setAutoForm({ ...autoForm, aircraftType: e.target.value.toUpperCase() })} placeholder="仅一种，例如 B738" required /></label>
          <label>预计起飞<input type="datetime-local" value={autoForm.plannedDepartureAt} onChange={e => setAutoForm({ ...autoForm, plannedDepartureAt: e.target.value })} required /></label>
          <label>预计进港<input type="datetime-local" value={autoForm.plannedArrivalAt} onChange={e => setAutoForm({ ...autoForm, plannedArrivalAt: e.target.value })} /></label>
          <label className="wide">航路<textarea value={autoForm.routeText} onChange={e => setAutoForm({ ...autoForm, routeText: e.target.value.toUpperCase() })} /></label>
          <label className="wide">备注<textarea value={autoForm.remarks} onChange={e => setAutoForm({ ...autoForm, remarks: e.target.value })} /></label>
          <button type="submit" disabled={!token || !isActive || busy === 'auto-request'}>{busy === 'auto-request' ? '申请中…' : '申请并领取'}</button>
        </form>
        <p className="muted-text">自动申请只创建单次签派；预计起飞必须晚于当前申请时刻，且不超过两小时。系统会先检查你是否在起飞机场，再检查该机型在出发地或可调度飞机。</p>
      </section>

      {isAdminMode && (
        <section className="content-card">
          <h3>管理员发布排班</h3>
          <form className="form-grid" onSubmit={async e => { e.preventDefault(); await onCreate(form); }}>
            <fieldset className="wide segmented-fieldset">
              <legend>排班类型</legend>
              <label className="checkbox-label"><input type="radio" checked={form.scheduleType === 'WEEKLY'} onChange={() => setForm({ ...form, scheduleType: 'WEEKLY' })} />周计划签派</label>
              <label className="checkbox-label"><input type="radio" checked={form.scheduleType === 'ONE_TIME'} onChange={() => setForm({ ...form, scheduleType: 'ONE_TIME' })} />单次签派</label>
            </fieldset>
            <label>去程航班号<input value={form.flightNumber || ''} onChange={e => setForm({ ...form, flightNumber: e.target.value.toUpperCase() })} required /></label>
            <label>出发机场<input value={form.dep || ''} onChange={e => setForm({ ...form, dep: e.target.value.toUpperCase() })} required /></label>
            <label>到达机场<input value={form.arr || ''} onChange={e => setForm({ ...form, arr: e.target.value.toUpperCase() })} required /></label>
            <label>机型<input value={form.aircraftType || ''} onChange={e => setForm({ ...form, aircraftType: e.target.value.toUpperCase() })} placeholder="B738, A320, B77W" required /></label>
            <label className="wide">去程公司航路<textarea value={form.routeText || ''} onChange={e => setForm({ ...form, routeText: e.target.value.toUpperCase() })} /></label>

            {form.scheduleType === 'ONE_TIME' ? (
              <>
                <label>去程预计出发<input type="datetime-local" value={form.plannedDepartureAt || ''} onChange={e => setForm({ ...form, plannedDepartureAt: e.target.value })} required /></label>
                <label>去程预计进港<input type="datetime-local" value={form.plannedArrivalAt || ''} onChange={e => setForm({ ...form, plannedArrivalAt: e.target.value })} required /></label>
              </>
            ) : (
              <>
                <label>去程 UTC 出发时刻<input type="time" value={form.departureTime || ''} onChange={e => setForm({ ...form, departureTime: e.target.value })} required /></label>
                <label>去程 UTC 进港时刻<input type="time" value={form.arrivalTime || ''} onChange={e => setForm({ ...form, arrivalTime: e.target.value })} required /></label>
                <fieldset className="wide weekday-fieldset">
                  <legend>去程每周执行日（UTC）</legend>
                  {weekdayOptions.map(({ label, day }) => {
                    const selectedDays: number[] = form.daysOfWeek || [];
                    return <label key={`out-${day}`} className="checkbox-label"><input type="checkbox" checked={selectedDays.includes(day)} onChange={e => toggleDay('daysOfWeek', day, e.target.checked)} />{label}</label>;
                  })}
                </fieldset>
              </>
            )}

            <fieldset className="wide segmented-fieldset">
              <legend>返程</legend>
              <label className="checkbox-label"><input type="checkbox" checked={Boolean(form.returnEnabled)} onChange={e => setForm({ ...form, returnEnabled: e.target.checked })} />同时发布返程</label>
            </fieldset>
            {form.returnEnabled && (
              <>
                <label>返程航班号<input value={form.returnFlightNumber || ''} onChange={e => setForm({ ...form, returnFlightNumber: e.target.value.toUpperCase() })} /></label>
                <label className="wide">返程公司航路<textarea value={form.returnRouteText || ''} onChange={e => setForm({ ...form, returnRouteText: e.target.value.toUpperCase() })} /></label>
                {form.scheduleType === 'ONE_TIME' ? (
                  <>
                    <label>返程预计出发<input type="datetime-local" value={form.returnPlannedDepartureAt || ''} onChange={e => setForm({ ...form, returnPlannedDepartureAt: e.target.value })} /></label>
                    <label>返程预计进港<input type="datetime-local" value={form.returnPlannedArrivalAt || ''} onChange={e => setForm({ ...form, returnPlannedArrivalAt: e.target.value })} /></label>
                  </>
                ) : (
                  <>
                    <label>返程 UTC 出发时刻<input type="time" value={form.returnDepartureTime || ''} onChange={e => setForm({ ...form, returnDepartureTime: e.target.value })} /></label>
                    <label>返程 UTC 进港时刻<input type="time" value={form.returnArrivalTime || ''} onChange={e => setForm({ ...form, returnArrivalTime: e.target.value })} /></label>
                    <fieldset className="wide weekday-fieldset">
                      <legend>返程每周执行日（UTC）</legend>
                      {weekdayOptions.map(({ label, day }) => {
                        const selectedDays: number[] = form.returnDaysOfWeek || [];
                        return <label key={`ret-${day}`} className="checkbox-label"><input type="checkbox" checked={selectedDays.includes(day)} onChange={e => toggleDay('returnDaysOfWeek', day, e.target.checked)} />{label}</label>;
                      })}
                    </fieldset>
                  </>
                )}
              </>
            )}
            <label>自动取消窗口/分钟<input type="number" min="15" value={form.cancelAfterMinutes || 120} onChange={e => setForm({ ...form, cancelAfterMinutes: Number(e.target.value) })} /></label>
            <label className="wide">备注<textarea value={form.remarks || ''} onChange={e => setForm({ ...form, remarks: e.target.value })} /></label>
            <button type="submit" disabled={!adminToken}>发布排班</button>
          </form>
        </section>
      )}
    </div>
  );
}

const weekdayOptions = [
  { label: '周一', day: 1 },
  { label: '周二', day: 2 },
  { label: '周三', day: 3 },
  { label: '周四', day: 4 },
  { label: '周五', day: 5 },
  { label: '周六', day: 6 },
  { label: '周日', day: 0 }
];

function isWeeklySchedule(schedule: FlightScheduleRecord): boolean {
  return schedule.scheduleType === 'WEEKLY_OCCURRENCE' || Boolean(schedule.isWeekly);
}

function utcDayBounds(date = new Date()): [Date, Date] {
  const start = new Date(date);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 1);
  return [start, end];
}

function utcWeekBounds(date = new Date()): [Date, Date] {
  const start = new Date(date);
  start.setUTCHours(0, 0, 0, 0);
  const day = start.getUTCDay();
  start.setUTCDate(start.getUTCDate() + (day === 0 ? -6 : 1 - day));
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 7);
  return [start, end];
}

function isUtcToday(value?: string | null): boolean {
  if (!value) return false;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return false;
  const [start, end] = utcDayBounds();
  return date >= start && date < end;
}

function isInCurrentUtcWeek(value?: string | null): boolean {
  if (!value) return false;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return false;
  const [start, end] = utcWeekBounds();
  return date >= start && date < end;
}

function weekDayName(value?: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '-';
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][date.getUTCDay()] || '-';
}

function canCancelDispatchSelection(dispatch: DispatchRecord): boolean {
  return !['ENROUTE', 'LANDED', 'SUBMITTED', 'APPROVED', 'COMPLETED', 'REJECTED'].includes(String(dispatch.status || '').toUpperCase());
}

function DispatchPage({ user, token, adminToken, dispatches, onRefresh, onCancelSelection, onUpdateRoute }: {
  user: CoreUser;
  token: string;
  adminToken: string;
  dispatches: DispatchRecord[];
  onRefresh: () => Promise<void>;
  onCancelSelection: (dispatch: DispatchRecord) => Promise<void>;
  onUpdateRoute: (dispatch: DispatchRecord, routeText: string) => Promise<DispatchRecord>;
}) {
  const myDispatches = dispatches.filter(d => d.userId === user.id).sort((a, b) => new Date(a.plannedDepartureAt || 0).getTime() - new Date(b.plannedDepartureAt || 0).getTime());
  const [selected, setSelected] = useState<DispatchRecord | null>(myDispatches[0] || null);
  const [packageDispatch, setPackageDispatch] = useState<DispatchRecord | null>(null);
  const [simbrief, setSimbrief] = useState({ username: '', userid: '' });
  const [routeEdit, setRouteEdit] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [simbriefImportError, setSimbriefImportError] = useState<string | null>(null);
  const briefing = packageDispatch?.briefing || selected?.briefing || null;
  const companyRoute = (packageDispatch?.schedule?.route?.routeText || selected?.schedule?.route?.routeText || '').trim();
  const currentRouteSource = isSimbriefImported(packageDispatch || selected) ? 'SimBrief OFP' : '公司航路 / 飞行员编辑';

  useEffect(() => {
    if (!selected && myDispatches[0]) setSelected(myDispatches[0]);
  }, [myDispatches.length]);

  async function openPackage(dispatch: DispatchRecord) {
    setSelected(dispatch);
    setBusy('package');
    try {
      const payload = await getDispatchPackage(dispatch.dbId || dispatch.id, token, adminToken || null);
      setPackageDispatch(payload.dispatch);
      setRouteEdit(payload.dispatch.route || '');
    } finally {
      setBusy(null);
    }
  }

  async function handleImportSimbrief() {
    if (!selected) return;
    setBusy('simbrief');
    setSimbriefImportError(null);
    try {
      const payload = await importSimbriefToDispatch(selected.dbId || selected.id, simbrief, token, adminToken || null);
      setSelected(payload.dispatch);
      setPackageDispatch(payload.dispatch);
      setRouteEdit(payload.dispatch.route || '');
      await onRefresh();
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'SimBrief OFP 导入失败。';
      setSimbriefImportError(reason);
    } finally {
      setBusy(null);
    }
  }

  async function handleUpdateRoute() {
    const target = packageDispatch || selected;
    if (!target) return;
    setBusy('route');
    try {
      const updated = await onUpdateRoute(target, routeEdit);
      setSelected(updated);
      setPackageDispatch(updated);
    } finally {
      setBusy(null);
    }
  }

  async function handleCancel(dispatch: DispatchRecord) {
    setBusy(`cancel-${dispatch.dbId || dispatch.id}`);
    try {
      await onCancelSelection(dispatch);
      setSelected(null);
      setPackageDispatch(null);
    } finally {
      setBusy(null);
    }
  }

  async function copyMonitorLogin(dispatch: DispatchRecord) {
    if (!token) {
      window.alert('请先登录网站，再复制监控登录信息。');
      return;
    }

    const dispatchId = String((dispatch as any).dbId || (dispatch as any).id || (dispatch as any).dispatchId || '').trim();
    if (!dispatchId) {
      window.alert('该签派缺少 ID，不能复制监控登录信息。请刷新页面后重试。');
      return;
    }

    setBusy('monitor-copy-' + dispatchId);
    try {
      const payload = await getMonitorLaunchInfo(token, dispatchId);
      const launchInfo = payload.launchInfo || {};
      const registration = String(
        launchInfo.registration ||
        launchInfo.aircraftRegistration ||
        launchInfo.assignedRegistration ||
        launchInfo.assignedAircraftRegistration ||
        ''
      ).trim().toUpperCase();

      if (!registration) {
        window.alert((payload.dispatch as any)?.monitorLaunchError || '后端没有返回可执飞飞机编号，不能复制监控登录信息。');
        return;
      }

      const text = JSON.stringify({
        kind: 'SKYBRIDGE_FLIGHT_MONITOR_LAUNCH',
        version: 3,
        serverUrl: launchInfo.serverUrl || API_ORIGIN || window.location.origin,
        token: launchInfo.token || token,
        dispatchId: String(launchInfo.dispatchId || dispatchId),
        registration,
        aircraftRegistration: registration,
        assignedRegistration: registration,
        assignedAircraftRegistration: registration,
        callsign: String(launchInfo.callsign || payload.dispatch?.callsign || dispatch.callsign || ''),
        flightNumber: String(launchInfo.flightNumber || payload.dispatch?.flightNumber || dispatch.flightNumber || ''),
        dep: String(launchInfo.dep || payload.dispatch?.dep || dispatch.dep || ''),
        arr: String(launchInfo.arr || payload.dispatch?.arr || dispatch.arr || ''),
        aircraftType: String(launchInfo.aircraftType || payload.dispatch?.aircraftType || dispatch.aircraftType || '')
      });

      try {
        await navigator.clipboard.writeText(text);
        window.alert('已复制监控登录信息：' + (launchInfo.callsign || dispatch.callsign || dispatchId) + ' / ' + registration);
      } catch {
        window.prompt('浏览器无法直接写入剪贴板，请复制下面这段内容到监控程序。', text);
      }

      await onRefresh();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : '复制监控登录信息失败。');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="page-stack">
      {simbriefImportError && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="simbrief-import-error-title">
          <div className="modal-card">
            <h3 id="simbrief-import-error-title">SimBrief 导入失败</h3>
            <p>{simbriefImportError}</p>
            <button type="button" onClick={() => setSimbriefImportError(null)}>知道了</button>
          </div>
        </div>
      )}
      <section className="content-card dispatch-hero-card">
        <div>
          <div className="section-title-row"><h2>我的签派</h2><button type="button" className="ghost-button" onClick={onRefresh}>刷新</button></div>
        </div>
        <div className="dispatch-metrics">
          <MetricCard label="已领取" value={myDispatches.length} hint="当前用户" />
          <MetricCard label="已导入 SimBrief" value={myDispatches.filter(isSimbriefImported).length} hint="正式签派" />
          <MetricCard label="待导入" value={myDispatches.filter(d => !isSimbriefImported(d)).length} hint="需导入 OFP" />
        </div>
      </section>

      <section className="content-card">
        <div className="section-title-row"><h3>已领取航班</h3></div>
        <div className="table-wrap dispatch-table-wrap">
          <table>
            <thead><tr><th>航班号</th><th>计划</th><th>航线</th><th>机型</th><th>SimBrief</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>
              {myDispatches.map(dispatch => (
                <tr key={dispatch.dbId || dispatch.id} className={selected && (selected.dbId || selected.id) === (dispatch.dbId || dispatch.id) ? 'selected-row' : ''}>
                  <td><strong>{dispatch.callsign}</strong><small>{dispatch.releaseNumber || dispatch.source || 'pending'}</small></td>
                  <td>{formatDateTime(dispatch.plannedDepartureAt)}<br /><small>到达 {formatDateTime(dispatch.plannedArrivalAt)}</small></td>
                  <td>{dispatch.dep} → {dispatch.arr}<br /><small>{dispatch.route || '等待 SimBrief/飞行员航路'}</small></td>
                  <td>{dispatch.aircraftType || '未指定'}<br /><small>{(dispatch as any).aircraftRegistration || (dispatch as any).registration || (dispatch as any).assignedRegistration || (dispatch as any).monitorLaunchInfo?.registration || dispatch.altitude || '-'}</small></td>
                  <td>{isSimbriefImported(dispatch) ? '已导入' : '未导入'}<br /><small>{isSimbriefImported(dispatch) && dispatch.blockFuelKg ? `${Math.round(dispatch.blockFuelKg)} kg` : '等待 OFP'}</small></td>
                  <td><StatusLabel value={dispatch.status || 'BOOKED'} /></td>
                  <td><div className="row-actions">
                    <button type="button" onClick={() => void openPackage(dispatch)} disabled={busy === 'package'}>查看</button>
                    <button type="button" className="ghost-button" disabled={busy === `monitor-copy-${dispatch.dbId || dispatch.id}`} onClick={() => void copyMonitorLogin(dispatch)}>复制监控登录</button>
                    <button type="button" className="danger-button small" disabled={!canCancelDispatchSelection(dispatch) || busy === `cancel-${dispatch.dbId || dispatch.id}`} title={!canCancelDispatchSelection(dispatch) ? '监控程序开始飞行后不能取消签派' : undefined} onClick={() => { if (window.confirm(`取消领取 ${dispatch.callsign}？`)) void handleCancel(dispatch); }}>取消选择</button>
                  </div></td>
                </tr>
              ))}
              {myDispatches.length === 0 && <tr><td colSpan={7}>你还没有领取排班。请先到“排班表”查询并领取航班。</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {selected && (
        <section className="content-card briefing-card">
          <div className="section-title-row">
            <h3>{selected.callsign} 签派包</h3>
            <button type="button" className="ghost-button" onClick={() => void openPackage(selected)} disabled={busy === 'package'}>重新读取</button>
          </div>
          <div className="briefing-grid">
            <BriefingPanel title="航班概况" items={[
              ['航班号', selected.callsign],
              ['起降', `${selected.dep} → ${selected.arr}`],
              ['机型', selected.aircraftType || '-'],
              ['计划离港', formatDateTime(selected.plannedDepartureAt)],
              ['计划进港', formatDateTime(selected.plannedArrivalAt)],
              ['领取截止', formatDateTime(selected.expiresAt)],
              ['规划模式', briefing?.planningMode === 'simbrief-authoritative' ? 'SimBrief 已校验' : '等待 SimBrief'],
              ['构型来源', briefing?.aircraftProfile?.source || selected.source || '-']
            ]} />
            <BriefingPanel title="载荷 / 燃油" items={[
              ['旅客', String((briefing?.payload.passengerCount || selected.passengerCount) ?? '-')],
              ['货物', kg(briefing?.payload.cargoKg || selected.cargoKg)],
              ['Payload', kg(briefing?.payload.payloadKg || selected.payloadKg)],
              ['ZFW / TOW', `${kg(briefing?.payload.estimatedZfwKg || selected.zfwKg)} / ${kg(briefing?.payload.towKg)}`],
              ['LDW', kg(briefing?.payload.landingWeightKg)],
              ['Block Fuel', kg(briefing?.fuel.blockFuelKg || selected.blockFuelKg)],
              ['Trip / Reserve', `${kg(briefing?.fuel.tripFuelKg || selected.tripFuelKg)} / ${kg(briefing?.fuel.reserveFuelKg || selected.reserveFuelKg)}`],
              ['Taxi / Cont', `${kg(briefing?.fuel.taxiFuelKg)} / ${kg(briefing?.fuel.contingencyFuelKg)}`]
            ]} />
            <BriefingPanel title="航路" items={[
              ['巡航高度', briefing?.cruiseAltitude || selected.altitude || '-'],
              ['距离', briefing?.route.distanceNm ? `${briefing.route.distanceNm} NM` : '-'],
              ['ETE', briefing?.route.estimatedEnrouteMinutes ? minutes(briefing.route.estimatedEnrouteMinutes) : '-'],
              ['公司航路', companyRoute || '-'],
              ['当前航路来源', briefing?.route.source || selected.source || '-']
            ]} />
          </div>
          <div className="simbrief-box">
            <h4>导入 SimBrief 最新 OFP</h4>
            <div className="form-grid">
              <label>SimBrief Username / Alias<input value={simbrief.username} onChange={e => setSimbrief({ ...simbrief, username: e.target.value })} /></label>
              <label>SimBrief User ID<input value={simbrief.userid} onChange={e => setSimbrief({ ...simbrief, userid: e.target.value })} /></label>
              <button type="button" onClick={() => void handleImportSimbrief()} disabled={busy === 'simbrief' || (!simbrief.username && !simbrief.userid)}>导入并校验</button>
            </div>
          </div>
          <div className="simbrief-box route-edit-box">
            <h4>航路</h4>
            <div className="route-source-line"><span>公司航路：{companyRoute || '-'}</span><span>当前来源：{currentRouteSource}</span></div>
            <textarea value={routeEdit} onChange={e => setRouteEdit(e.target.value.toUpperCase())} />
            <button type="button" onClick={() => void handleUpdateRoute()} disabled={busy === 'route' || !routeEdit.trim()}>保存航路</button>
          </div>
          <div className="weather-grid">
            <WeatherBox title="出发机场气象" weather={briefing?.weather.departure} />
            <WeatherBox title="到达机场气象" weather={briefing?.weather.arrival} />
            {(briefing?.weather.alternates || []).map(item => <WeatherBox key={`alt-${item.icao}`} title={`备降机场 ${item.icao}`} weather={item} />)}
          </div>
          <RouteWindStrip winds={briefing?.weather.enrouteWinds || []} />
          <WeatherResources maps={briefing?.weather.maps || []} notes={briefing?.weather.notes || []} ofp={briefing?.ofp} />
          <div className="ofp-panel">
            <h4>Operational Flight Plan</h4>
            <pre>{briefing?.ofp.text || '暂无 OFP 文本。'}</pre>
          </div>
        </section>
      )}
    </div>
  );
}

function isScheduleClaimable(schedule: FlightScheduleRecord): boolean {
  if (schedule.assignedUserId) return false;
  if (!['PUBLISHED', 'ACTIVE', 'DRAFT'].includes(schedule.status || 'PUBLISHED')) return false;
  if (!schedule.plannedDepartureAt) return true;
  const expiresAt = new Date(new Date(schedule.plannedDepartureAt).getTime() + (schedule.cancelAfterMinutes || 120) * 60_000);
  return expiresAt.getTime() > Date.now();
}

function isDispatchClaimable(dispatch: DispatchRecord): boolean {
  const status = dispatch.status || 'DRAFT';
  if (dispatch.userId) return false;
  if (!['PUBLISHED', 'DRAFT'].includes(status)) return false;
  if (!dispatch.expiresAt) return true;
  return new Date(dispatch.expiresAt).getTime() > Date.now();
}

function BriefingPanel({ title, items }: { title: string; items: Array<[string, string]> }) {
  return <div className="briefing-panel"><h4>{title}</h4>{items.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>;
}

function WeatherBox({ title, weather }: { title: string; weather?: DispatchBriefing['weather']['departure'] }) {
  return (
    <div className="weather-box">
      <h4>{title}</h4>
      <p><strong>{weather?.icao || '-'}</strong> · {weather?.source || 'aviationweather.gov'}</p>
      <pre>{weather?.metar || weather?.error || '暂无 METAR。'}</pre>
      <pre>{weather?.taf || '暂无 TAF。'}</pre>
    </div>
  );
}

function RouteWindStrip({ winds }: { winds: NonNullable<DispatchBriefing['weather']['enrouteWinds']> }) {
  if (!winds.length) {
    return (
      <div className="content-note route-wind-note">
        <strong>航路风温：</strong>暂无航路风温数据。
      </div>
    );
  }
  const sampled = winds.length > 12 ? winds.filter((_, index) => index % Math.ceil(winds.length / 12) === 0).slice(0, 12) : winds;
  const maxWind = Math.max(20, ...sampled.map(item => item.windSpeedKt || 0));
  return (
    <div className="route-wind-card">
      <div className="section-title-row"><h4>航路风温剖面</h4></div>
      <div className="wind-strip">
        {sampled.map((item, index) => {
          const speed = item.windSpeedKt || 0;
          const height = Math.max(10, Math.round((speed / maxWind) * 88));
          return (
            <div className="wind-sample" key={`${item.ident}-${index}`}>
              <div className="wind-bar-wrap"><div className="wind-bar" style={{ height: `${height}px` }} /></div>
              <strong>{item.ident}</strong>
              <span>{item.flightLevel || '-'}</span>
              <span>{item.windDirDeg !== undefined ? `${item.windDirDeg}°` : '---'} / {speed ? `${speed} kt` : '---'}</span>
              <span>{item.oatC !== undefined ? `${item.oatC}°C` : ''}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function WeatherResources({ maps, notes, ofp }: { maps: NonNullable<DispatchBriefing['weather']['maps']>; notes: string[]; ofp?: DispatchBriefing['ofp'] }) {
  const imageLinks = ofp?.imageLinks || [];
  return (
    <div className="weather-resources-card">
      <div className="section-title-row"><h4>航路天气图层与原始资料</h4></div>
      <div className="resource-grid">
        {maps.map(item => (
          <a className="resource-link" key={item.url} href={item.url} target="_blank" rel="noreferrer">
            <strong>{item.title}</strong>
            <span>{item.source}</span>
            <small>{item.note}</small>
          </a>
        ))}
        {ofp?.pdfUrl && <a className="resource-link" href={ofp.pdfUrl} target="_blank" rel="noreferrer"><strong>SimBrief OFP PDF</strong><span>SimBrief</span><small>打开原始 PDF/LIDO 排版。</small></a>}
        {imageLinks.map((url, index) => <a className="resource-link" key={url} href={url} target="_blank" rel="noreferrer"><strong>SimBrief 图像 {index + 1}</strong><span>外部图片</span><small>本站只提供链接，不直接注入 HTML。</small></a>)}
      </div>
      {notes.length > 0 && <ul className="resource-notes">{notes.map(note => <li key={note}>{note}</li>)}</ul>}
    </div>
  );
}

function kg(value: unknown): string {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? `${Math.round(numeric)} kg` : '-';
}

function minutes(value: number): string {
  return `${Math.floor(value / 60)}h ${String(value % 60).padStart(2, '0')}m`;
}

function formatDateTime(value?: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '-';
  return date.toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function formatUtcDateTime(value?: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '-';
  const pad = (num: number) => String(num).padStart(2, '0');
  return `${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`;
}

function toDatetimeLocal(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}


function normalizeAircraftCode(value?: unknown): string {
  return String(value || '').trim().toUpperCase();
}

function parseAircraftTypes(value?: unknown): string[] {
  return Array.from(new Set(String(value || '').split(/[\s,，、;；/]+/).map(normalizeAircraftCode).filter(Boolean)));
}

function scheduleAircraftChoices(schedule: FlightScheduleRecord): string[] {
  const raw = [
    ...(schedule.allowedAircraftTypes || []),
    ...(schedule.allowedAircraftModels || []).map(item => item.aircraftModel?.code || item.aircraftModel?.icaoType),
    schedule.aircraftModel?.code,
    ...(schedule.dispatches || []).map(dispatch => dispatch.aircraftType)
  ];
  return Array.from(new Set(raw.map(normalizeAircraftCode).filter(Boolean)));
}

function defaultAutoDateTime(minutesFromNow: number): string {
  return toDatetimeLocal(new Date(Date.now() + minutesFromNow * 60_000));
}

function MonitorPage({ flights, selectedFlight, onSelectFlight, onCancel }: { flights: ActiveFlight[]; selectedFlight: ActiveFlight | null; onSelectFlight: (flight: ActiveFlight) => void; onCancel: (flight: ActiveFlight) => Promise<void> }) {
  return (
    <div className="monitor-page">
      <section className="monitor-map-card"><LeafletFlightMap flights={flights} /></section>
      <section className="content-card monitor-table-card">
        <div className="section-title-row"><h2>在线航班</h2><span className="subtle">{flights.length} 架在线</span></div>
        <div className="monitor-grid">
          <div className="table-wrap fixed-flight-table">
            <table>
              <thead><tr><th>呼号</th><th>航线</th><th>高度</th><th>地速</th><th>航向</th><th>阶段</th><th>更新时间</th></tr></thead>
              <tbody>
                {flights.map(flight => (
                  <tr key={flight.id} className={selectedFlight?.id === flight.id ? 'selected-row' : ''} onClick={() => onSelectFlight(flight)}>
                    <td><strong>{flight.callsign}</strong></td>
                    <td>{flight.dep || '----'} → {flight.arr || '----'}</td>
                    <td>{Math.round(flight.altitudeFt).toLocaleString()} ft</td>
                    <td>{Math.round(flight.groundSpeedKt)} kt</td>
                    <td>{Math.round(flight.headingDeg)}°</td>
                    <td>{phaseLabel[flight.phase] || flight.phase}</td>
                    <td>{new Date(flight.updatedAt).toLocaleTimeString()}</td>
                  </tr>
                ))}
                {flights.length === 0 && <tr><td colSpan={7}>暂无在线航班。</td></tr>}
              </tbody>
            </table>
          </div>
          <aside className="flight-detail-panel">
            <h3>航班详情</h3>
            {selectedFlight ? (
              <div className="detail-list">
                <Detail label="呼号" value={selectedFlight.callsign} />
                <Detail label="机型" value={selectedFlight.aircraftType} />
                <Detail label="航线" value={`${selectedFlight.dep || '----'} → ${selectedFlight.arr || '----'}`} />
                <Detail label="坐标" value={`${selectedFlight.lat.toFixed(4)}, ${selectedFlight.lon.toFixed(4)}`} />
                <Detail label="垂直速度" value={`${Math.round(selectedFlight.verticalSpeedFpm)} fpm`} />
                <Detail label="地面状态" value={selectedFlight.onGround ? '在地面' : '空中'} />
                <Detail label="数据源" value={selectedFlight.source} />
                <button type="button" className="danger-button" onClick={() => onCancel(selectedFlight)}>终止同步</button>
              </div>
            ) : null}
          </aside>
        </div>
      </section>
    </div>
  );
}

function FleetPage({ adminToken, isAdminMode, fleetAircraft, aircraftModels, onLoadModels, onCreateModel, onUpdateModel, onCreateFleet, onUpdateFleet, onDeleteModel, onDeleteFleet }: {
  adminToken: string;
  isAdminMode: boolean;
  fleetAircraft: FleetAircraftRecord[];
  aircraftModels: AircraftModelRecord[];
  onLoadModels: () => Promise<void>;
  onCreateModel: (input: typeof defaultAircraftModel) => Promise<void>;
  onUpdateModel: (model: AircraftModelRecord, input: typeof defaultAircraftModel) => Promise<void>;
  onCreateFleet: (input: typeof defaultFleetAircraft) => Promise<void>;
  onUpdateFleet: (aircraft: FleetAircraftRecord, input: typeof defaultFleetAircraft & { status?: string }) => Promise<void>;
  onDeleteModel: (model: AircraftModelRecord) => Promise<void>;
  onDeleteFleet: (aircraft: FleetAircraftRecord) => Promise<void>;
}) {
  const [modelForm, setModelForm] = useState(defaultAircraftModel);
  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const [modelEditForm, setModelEditForm] = useState(defaultAircraftModel);
  const [fleetForm, setFleetForm] = useState(defaultFleetAircraft);
  const [editingFleetId, setEditingFleetId] = useState<string | null>(null);
  const [fleetEditForm, setFleetEditForm] = useState({ ...defaultFleetAircraft, status: 'ACTIVE' });
  function startEditModel(model: AircraftModelRecord) {
    setEditingModelId(model.id || model.code);
    setModelEditForm(aircraftModelToForm(model));
  }
  function cancelEditModel() {
    setEditingModelId(null);
    setModelEditForm(defaultAircraftModel);
  }
  function startEditFleet(aircraft: FleetAircraftRecord) {
    setEditingFleetId(aircraft.id || aircraft.registration);
    setFleetEditForm({
      registration: aircraft.registration || '',
      aircraftModelCode: aircraft.aircraftModel?.code || '',
      remarks: aircraft.remarks || '',
      status: aircraft.status || 'ACTIVE'
    });
  }
  function cancelEditFleet() {
    setEditingFleetId(null);
    setFleetEditForm({ ...defaultFleetAircraft, status: 'ACTIVE' });
  }
  useEffect(() => { void onLoadModels(); }, []);
  return (
    <div className="page-stack">
      <section className="content-card">
        <h2>机队信息</h2>
        <div className="table-wrap fleet-table-wrap">
          <table>
            <thead><tr><th>飞机编号</th><th>机型</th><th>状态</th><th>位置</th><th>备注</th><th>操作</th></tr></thead>
            <tbody>
              {fleetAircraft.map(aircraft => (
                <>
                  <tr key={aircraft.id || aircraft.registration}>
                    <td><strong>{aircraft.registration}</strong></td>
                    <td>{aircraft.aircraftModel?.name || aircraft.aircraftModel?.code || '未知机型'}</td>
                    <td>{aircraft.isDispatchBound ? '正在值机' : aircraft.status}</td>
                    <td>{aircraft.locationLabel || aircraft.monitoringLocation?.label || aircraft.locationIcao || aircraft.monitoringLocation?.icao || 'ZSNJ'}</td>
                    <td>{aircraft.remarks || '-'}</td>
                    <td>{isAdminMode ? <div className="row-actions"><button type="button" className="small" onClick={() => startEditFleet(aircraft)}>编辑</button><button type="button" className="danger-button small" onClick={() => { if (window.confirm(`确定删除机队飞机 ${aircraft.registration}？`)) void onDeleteFleet(aircraft); }}>删除</button></div> : '-'}</td>
                  </tr>
                  {isAdminMode && editingFleetId === (aircraft.id || aircraft.registration) && (
                    <tr key={`${aircraft.id || aircraft.registration}-edit`}><td colSpan={6}>
                      <form className="form-grid inline-edit-form" onSubmit={async e => { e.preventDefault(); await onUpdateFleet(aircraft, fleetEditForm); cancelEditFleet(); }}>
                        <label>飞机编号<input value={fleetEditForm.registration} onChange={e => setFleetEditForm({ ...fleetEditForm, registration: e.target.value.toUpperCase() })} /></label>
                        <label>机型代码<input value={fleetEditForm.aircraftModelCode} onChange={e => setFleetEditForm({ ...fleetEditForm, aircraftModelCode: e.target.value.toUpperCase() })} list="model-codes" /></label>
                        <label>状态<select value={fleetEditForm.status} onChange={e => setFleetEditForm({ ...fleetEditForm, status: e.target.value })}><option value="ACTIVE">ACTIVE</option><option value="MAINTENANCE">MAINTENANCE</option><option value="RETIRED">RETIRED</option></select></label>
                        <label>备注<input value={fleetEditForm.remarks} onChange={e => setFleetEditForm({ ...fleetEditForm, remarks: e.target.value })} /></label>
                        <div className="row-actions"><button type="submit" disabled={!adminToken || !fleetEditForm.registration.trim()}>保存修改</button><button type="button" className="ghost-button small" onClick={cancelEditFleet}>取消</button></div>
                      </form>
                    </td></tr>
                  )}
                </>
              ))}
              {fleetAircraft.length === 0 && <tr><td colSpan={6}>暂无机队数据。</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      <section className="content-card">
        <h2>机型信息</h2>
        <div className="table-wrap model-table-wrap">
          <table>
            <thead><tr><th>代码</th><th>制造商</th><th>名称</th><th>分类</th><th>ICAO</th><th>发动机数</th><th>状态</th><th>飞机数</th><th>操作</th></tr></thead>
            <tbody>
              {aircraftModels.map(model => {
                const modelKey = model.id || model.code;
                return (
                  <Fragment key={modelKey}>
                    <tr>
                      <td><strong>{model.code}</strong></td>
                      <td>{model.manufacturer || '-'}</td>
                      <td>{model.name || '-'}</td>
                      <td>{model.category || '-'}</td>
                      <td>{model.icaoType || '-'}</td>
                      <td>{model.engineCount ?? '-'}</td>
                      <td>{model.allowed === false ? '停用' : '允许'}</td>
                      <td>{model._count?.fleetAircraft || 0}</td>
                      <td>{isAdminMode ? <div className="row-actions"><button type="button" className="small" onClick={() => startEditModel(model)}>编辑</button><button type="button" className="danger-button small" onClick={() => { if (window.confirm(`确定删除机型 ${model.code}？该操作也会删除属于此机型的机队飞机。`)) void onDeleteModel(model); }}>删除机型</button></div> : '-'}</td>
                    </tr>
                    {isAdminMode && editingModelId === modelKey && (
                      <tr><td colSpan={9}>
                        <form className="form-grid inline-edit-form" onSubmit={async e => { e.preventDefault(); await onUpdateModel(model, modelEditForm); cancelEditModel(); }}>
                          <label>代码<input value={modelEditForm.code} onChange={e => setModelEditForm({ ...modelEditForm, code: e.target.value.toUpperCase() })} /></label>
                          <label>制造商<input value={modelEditForm.manufacturer} onChange={e => setModelEditForm({ ...modelEditForm, manufacturer: e.target.value })} /></label>
                          <label>名称<input value={modelEditForm.name} onChange={e => setModelEditForm({ ...modelEditForm, name: e.target.value })} /></label>
                          <label>分类<input value={modelEditForm.category} onChange={e => setModelEditForm({ ...modelEditForm, category: e.target.value })} /></label>
                          <label>ICAO<input value={modelEditForm.icaoType} onChange={e => setModelEditForm({ ...modelEditForm, icaoType: e.target.value.toUpperCase() })} /></label>
                          <label>发动机数<input type="number" min={0} value={modelEditForm.engineCount} onChange={e => setModelEditForm({ ...modelEditForm, engineCount: Number(e.target.value) })} /></label>
                          <label>允许使用<select value={modelEditForm.allowed ? 'true' : 'false'} onChange={e => setModelEditForm({ ...modelEditForm, allowed: e.target.value === 'true' })}><option value="true">允许</option><option value="false">停用</option></select></label>
                          <label>MSFS ATC TYPE<input value={modelEditForm.msfsAtcType} onChange={e => setModelEditForm({ ...modelEditForm, msfsAtcType: e.target.value.toUpperCase() })} /></label>
                          <label>MSFS ATC MODEL<input value={modelEditForm.msfsAtcModel} onChange={e => setModelEditForm({ ...modelEditForm, msfsAtcModel: e.target.value.toUpperCase() })} /></label>
                          <label className="wide">MSFS 别名<textarea value={modelEditForm.msfsAliases} onChange={e => setModelEditForm({ ...modelEditForm, msfsAliases: e.target.value })} /></label>
                          <label className="wide">TITLE 关键字<textarea value={modelEditForm.msfsTitlePatterns} onChange={e => setModelEditForm({ ...modelEditForm, msfsTitlePatterns: e.target.value })} /></label>
                          <div className="row-actions"><button type="submit" disabled={!adminToken || !modelEditForm.code.trim()}>保存修改</button><button type="button" className="ghost-button small" onClick={cancelEditModel}>取消</button></div>
                        </form>
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
              {aircraftModels.length === 0 && <tr><td colSpan={9}>暂无机型数据。</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      {isAdminMode && (
        <section className="two-column-section">
          <div className="content-card">
            <h3>管理员：机型维护</h3>
            <form className="form-grid one-column" onSubmit={async e => { e.preventDefault(); await onCreateModel(modelForm); }}>
              <label>代码<input value={modelForm.code} onChange={e => setModelForm({ ...modelForm, code: e.target.value.toUpperCase() })} /></label>
              <label>制造商<input value={modelForm.manufacturer} onChange={e => setModelForm({ ...modelForm, manufacturer: e.target.value })} /></label>
              <label>名称<input value={modelForm.name} onChange={e => setModelForm({ ...modelForm, name: e.target.value })} /></label>
              <label>分类<input value={modelForm.category} onChange={e => setModelForm({ ...modelForm, category: e.target.value })} /></label>
              <label>ICAO<input value={modelForm.icaoType} onChange={e => setModelForm({ ...modelForm, icaoType: e.target.value.toUpperCase() })} /></label>
              <label>发动机数<input type="number" min={0} value={modelForm.engineCount} onChange={e => setModelForm({ ...modelForm, engineCount: Number(e.target.value) })} /></label>
              <label>允许使用<select value={modelForm.allowed ? 'true' : 'false'} onChange={e => setModelForm({ ...modelForm, allowed: e.target.value === 'true' })}><option value="true">允许</option><option value="false">停用</option></select></label>
              <label>MSFS ATC TYPE<input value={modelForm.msfsAtcType} onChange={e => setModelForm({ ...modelForm, msfsAtcType: e.target.value.toUpperCase() })} /></label>
              <label>MSFS ATC MODEL<input value={modelForm.msfsAtcModel} onChange={e => setModelForm({ ...modelForm, msfsAtcModel: e.target.value.toUpperCase() })} /></label>
              <label className="wide">MSFS 别名<textarea value={modelForm.msfsAliases} onChange={e => setModelForm({ ...modelForm, msfsAliases: e.target.value })} /></label>
              <label className="wide">TITLE 关键字<textarea value={modelForm.msfsTitlePatterns} onChange={e => setModelForm({ ...modelForm, msfsTitlePatterns: e.target.value })} /></label>
              <button type="submit" disabled={!adminToken || !modelForm.code.trim()}>新增 / 保存机型</button>
            </form>
          </div>
          <div className="content-card">
            <h3>管理员：新增/更新飞机</h3>
            <form className="form-grid one-column" onSubmit={async e => { e.preventDefault(); await onCreateFleet(fleetForm); }}>
              <label>飞机编号<input value={fleetForm.registration} onChange={e => setFleetForm({ ...fleetForm, registration: e.target.value.toUpperCase() })} /></label>
              <label>机型代码<input value={fleetForm.aircraftModelCode} onChange={e => setFleetForm({ ...fleetForm, aircraftModelCode: e.target.value.toUpperCase() })} list="model-codes" /></label>
              <datalist id="model-codes">{aircraftModels.map(model => <option key={model.id} value={model.code} />)}</datalist>
              <label>备注<input value={fleetForm.remarks} onChange={e => setFleetForm({ ...fleetForm, remarks: e.target.value })} /></label>
              <button type="submit" disabled={!adminToken || !fleetForm.registration.trim()}>保存飞机</button>
            </form>
          </div>
        </section>
      )}
    </div>
  );
}

function ProfilePage({ user, isAdminMode, onSave }: { user: CoreUser; isAdminMode: boolean; onSave: (input: { displayName?: string; avatarUrl?: string; qqNumber?: string; department?: string; bio?: string; email?: string }) => Promise<void> }) {
  const [form, setForm] = useState({ displayName: user.profile?.displayName || '', avatarUrl: user.profile?.avatarUrl || '', qqNumber: user.profile?.qqNumber || '', department: user.profile?.department || '', bio: user.profile?.bio || '', email: user.email || '' });
  return (
    <div className="page-stack">
      <section className="profile-header content-card">
        <Avatar user={user} large />
        <div><h2>{user.profile?.displayName || 'SKY 成员'}</h2><p>{user.profile?.department || '成员'} · <StatusLabel value={user.status} /></p></div>
      </section>
      <section className="content-card">
        <h3>编辑个人信息</h3>
        <form className="form-grid" onSubmit={async e => { e.preventDefault(); await onSave(form); }}>
          <label>显示名称<input value={form.displayName} onChange={e => setForm({ ...form, displayName: e.target.value })} /></label>
          <label>头像 URL<input value={form.avatarUrl} onChange={e => setForm({ ...form, avatarUrl: e.target.value })} /></label>
          <label>邮箱<input value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label>
          <label>QQ 号<input value={form.qqNumber} onChange={e => setForm({ ...form, qqNumber: e.target.value })} /></label>
          <label>部门/小组/部门<input value={form.department} onChange={e => setForm({ ...form, department: e.target.value })} /></label>
          <label className="wide">个人简介<textarea value={form.bio} onChange={e => setForm({ ...form, bio: e.target.value })} /></label>
          <button type="submit">保存个人信息</button>
        </form>
      </section>
    </div>
  );
}

function AdminLoginPage({ adminUser, onLogin, onExit }: { adminUser: CoreUser | null; onLogin: (input: { username: string; password: string }) => Promise<void>; onExit: () => void }) {
  const [form, setForm] = useState({ username: '', password: '' });
  const [busy, setBusy] = useState(false);
  if (adminUser) {
    return <section className="content-card"><h2>管理员模式已开启</h2><p>当前管理员：{adminUser.profile?.displayName || '管理员'}</p><button type="button" onClick={onExit}>退出管理员模式</button></section>;
  }
  return (
    <section className="content-card narrow-card">
      <h2>管理员二次登录</h2>
      <form className="form-grid one-column" onSubmit={async e => { e.preventDefault(); setBusy(true); try { await onLogin(form); } finally { setBusy(false); } }}>
        <label>管理员用户名<input value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} /></label>
        <label>管理员密码<input type="password" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /></label>
        <button type="submit" disabled={busy}>{busy ? '验证中…' : '进入管理员模式'}</button>
      </form>
    </section>
  );
}

function AdmissionAdminPage({ applications, invitationCodes, onRefresh, onApprove, onReject, onCreateCode }: { applications: MembershipApplication[]; invitationCodes: InvitationCode[]; onRefresh: () => Promise<void>; onApprove: (id: string) => Promise<void>; onReject: (id: string) => Promise<void>; onCreateCode: (input: Partial<InvitationCode>) => Promise<void> }) {
  const [codeForm, setCodeForm] = useState<any>({ code: '', description: '', maxUses: '' });
  return (
    <div className="page-stack">
      <section className="content-card">
        <div className="section-title-row"><h2>准入审核</h2><button type="button" className="ghost-button" onClick={onRefresh}>刷新</button></div>
        <div className="table-wrap fixed-admin-table">
          <table><thead><tr><th>申请人</th><th>邀请码</th><th>说明</th><th>提交时间</th><th>操作</th></tr></thead><tbody>
            {applications.map(app => <tr key={app.id}><td>{app.displayName || app.user?.profile?.displayName || '未命名'}</td><td>{app.inviteCodeSnapshot || '-'}</td><td>{app.applicantNote || '-'}</td><td>{new Date(app.createdAt).toLocaleString()}</td><td><button onClick={() => onApprove(app.id)}>通过</button><button className="danger-button small" onClick={() => onReject(app.id)}>驳回</button></td></tr>)}
            {applications.length === 0 && <tr><td colSpan={5}>暂无待审核申请。</td></tr>}
          </tbody></table>
        </div>
      </section>
      <section className="two-column-section">
        <div className="content-card">
          <h3>创建/更新邀请码</h3>
          <form className="form-grid one-column" onSubmit={async e => { e.preventDefault(); await onCreateCode(codeForm); }}>
            <label>邀请码<input value={codeForm.code} onChange={e => setCodeForm({ ...codeForm, code: e.target.value.toUpperCase() })} /></label>
            <label>说明<input value={codeForm.description} onChange={e => setCodeForm({ ...codeForm, description: e.target.value })} /></label>
            <label>最大次数<input type="number" value={codeForm.maxUses} onChange={e => setCodeForm({ ...codeForm, maxUses: Number(e.target.value) })} /></label>
            <button type="submit">保存邀请码</button>
          </form>
        </div>
        <div className="content-card">
          <h3>邀请码列表</h3>
          <div className="mini-list">{invitationCodes.map(code => <div key={code.id}><strong>{code.code}</strong><span>{code.usedCount}/{code.maxUses ?? '∞'} · {code.description || '无说明'}</span></div>)}</div>
        </div>
      </section>
    </div>
  );
}

function MembersAdminPage({ users, currentAdminUser, onRefresh, onSave, onDelete }: { users: CoreUser[]; currentAdminUser: CoreUser | null; onRefresh: () => Promise<void>; onSave: (member: CoreUser, input: any) => Promise<void>; onDelete: (member: CoreUser) => Promise<void> }) {
  const [editing, setEditing] = useState<CoreUser | null>(null);
  const [form, setForm] = useState<any>({});
  function startEdit(member: CoreUser) {
    setEditing(member);
    setForm({ displayName: member.profile?.displayName || '', status: member.status, qqNumber: member.profile?.qqNumber || '', department: member.profile?.department || '', rankCode: member.ranks?.[0]?.code || '', rankName: member.ranks?.[0]?.name || '' });
  }
  return (
    <div className="page-stack">
      <section className="content-card">
        <div className="section-title-row"><h2>成员管理</h2><button type="button" className="ghost-button" onClick={onRefresh}>刷新</button></div>
        <div className="table-wrap fixed-admin-table"><table><thead><tr><th>成员</th><th>状态</th><th>等级</th><th>管理员</th><th>操作</th></tr></thead><tbody>
          {users.map(member => <tr key={member.id}><td>{member.profile?.displayName || '-'}</td><td><StatusLabel value={member.status} /></td><td>{member.ranks?.map(r => r.name).join(', ') || '-'}</td><td>{member.adminRoles?.map(r => r.name).join(', ') || '-'}</td><td><div className="row-actions"><button onClick={() => startEdit(member)}>编辑</button><button className="danger-button small" disabled={currentAdminUser?.id === member.id} title={currentAdminUser?.id === member.id ? '不能删除当前管理员账号' : '删除成员和登录账号'} onClick={() => { if (window.confirm(`确定删除成员 ${member.profile?.displayName || member.id}？该操作会删除登录账号、会话和准入申请。`)) void onDelete(member); }}>删除</button></div></td></tr>)}
        </tbody></table></div>
      </section>
      {editing && <section className="content-card"><h3>编辑成员：{editing.profile?.displayName || editing.id}</h3><form className="form-grid" onSubmit={async e => { e.preventDefault(); await onSave(editing, form); setEditing(null); }}>
        <label>显示名称<input value={form.displayName} onChange={e => setForm({ ...form, displayName: e.target.value })} /></label>
        <label>状态<select value={form.status} onChange={e => setForm({ ...form, status: e.target.value })}><option value="PENDING">PENDING</option><option value="ACTIVE">ACTIVE</option><option value="SUSPENDED">SUSPENDED</option><option value="ARCHIVED">ARCHIVED</option></select></label>
        <label>QQ 号<input value={form.qqNumber} onChange={e => setForm({ ...form, qqNumber: e.target.value })} /></label>
        <label>部门<input value={form.department} onChange={e => setForm({ ...form, department: e.target.value })} /></label>
        <label>等级代码<input value={form.rankCode} onChange={e => setForm({ ...form, rankCode: e.target.value.toUpperCase() })} /></label>
        <label>等级名称<input value={form.rankName} onChange={e => setForm({ ...form, rankName: e.target.value })} /></label>
        <button type="submit">保存成员</button><button type="button" className="ghost-button" onClick={() => setEditing(null)}>取消</button>
      </form></section>}
    </div>
  );
}

function MetricCard({ label, value, hint }: { label: string; value: string | number; hint: string }) {
  return <article className="metric-card"><span>{label}</span><strong>{value}</strong><small>{hint}</small></article>;
}

function FeatureCard({ title, text, onClick }: { title: string; text: string; onClick: () => void }) {
  return <button type="button" className="feature-card" onClick={onClick}><strong>{title}</strong><span>{text}</span></button>;
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div><span>{label}</span><strong>{value}</strong></div>;
}

function StatusLabel({ value }: { value: string }) {
  return <span className={`status-label status-${value.toLowerCase()}`}>{value}</span>;
}

function Avatar({ user, large = false }: { user: CoreUser; large?: boolean }) {
  const avatarUrl = user.profile?.avatarUrl;
  const name = user.profile?.displayName || 'SKY';
  if (avatarUrl) return <img className={`avatar ${large ? 'large' : ''}`} src={avatarUrl} alt={name} />;
  return <span className={`avatar default-avatar ${large ? 'large' : ''}`}>{initials(name)}</span>;
}

function initials(name: string): string {
  const letters = name.trim().replace(/\s+/g, '').slice(0, 2);
  return letters || 'N';
}

function LoadingScreen() {
  return <div className="loading-screen"><img src="/sky-skybridge-logo.png" alt="SKY" /><span>正在进入模拟飞行运行中心…</span></div>;
}

function pageFromHash(): PageKey {
  const raw = window.location.hash.replace('#', '') as PageKey;
  const allowed: PageKey[] = ['home', 'schedule', 'dispatch', 'monitor', 'monitoring-suite', 'fleet', 'profile', 'usage', 'admin-login', 'admin-admission', 'admin-members'];
  return allowed.includes(raw) ? raw : 'home';
}

function upsert<T>(items: T[], item: T, getKey: (value: T) => string): T[] {
  const key = getKey(item);
  const exists = items.some(current => getKey(current) === key);
  return exists ? items.map(current => getKey(current) === key ? item : current) : [...items, item];
}
