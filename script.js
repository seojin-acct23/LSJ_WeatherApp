// =====================================================
//  날씨 정보 모바일 웹앱 (STEP 01 ~ 06 통합본)
//  - 지역 선택 / 모의 데이터 모드
//  - 시간별·주간 예보 + SVG 기온 그래프
//  - Open-Meteo 실시간 API / Geocoding 도시 검색
//  - GPS 현재 위치 / 즐겨찾기(localStorage) / 섭씨·화씨
// =====================================================

// ---------- 0. 도우미 함수 ----------
const $ = (id) => document.getElementById(id);

// HTML 요소를 만들어 부모에 추가 (textContent 사용 → 외부 문자열도 안전)
function el(parent, tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  parent.append(e);
  return e;
}

// SVG 요소를 만들어 부모에 추가
function svgEl(parent, tag, attrs, text) {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  parent.append(e);
  return e;
}

// localStorage 읽기·쓰기 (사생활 보호 모드 등에서 실패해도 앱이 멈추지 않게)
function loadJSON(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : JSON.parse(v);
  } catch { return fallback; }
}
function saveJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { return false; }
}

// ---------- 1. 날씨 코드(WMO) → 한글 설명·아이콘·배경 ----------
// [이 값 이하의 코드, 설명, 아이콘, 배경 테마]
const WMO = [
  [0, "맑음", "☀️", "clear"], [1, "대체로 맑음", "🌤️", "clear"],
  [2, "구름 조금", "⛅", "clear"], [3, "흐림", "☁️", "cloud"],
  [48, "안개", "🌫️", "cloud"], [57, "이슬비", "🌦️", "rain"],
  [67, "비", "🌧️", "rain"], [77, "눈", "🌨️", "snow"],
  [82, "소나기", "🌦️", "rain"], [86, "눈 소나기", "🌨️", "snow"],
  [99, "뇌우", "⛈️", "storm"]
];
function describe(code) {
  if (code == null) return { text: "정보 없음", icon: "❔", sky: "cloud" };
  const [, text, icon, sky] = WMO.find(([max]) => code <= max) || WMO[WMO.length - 1];
  return { text, icon, sky };
}

// ---------- 2. 기본 지역과 학습용 모의 데이터 ----------
const CITIES = [
  { id: "seoul",   name: "서울", lat: 37.5665, lon: 126.978,
    mock: { temp: 23, feels: 22, hum: 56, wind: 2.2, code: 2,  max: 25, min: 16, pop: 20 } },
  { id: "busan",   name: "부산", lat: 35.1796, lon: 129.0756,
    mock: { temp: 26, feels: 27, hum: 68, wind: 3.4, code: 0,  max: 28, min: 20, pop: 10 } },
  { id: "jeju",    name: "제주", lat: 33.4996, lon: 126.5312,
    mock: { temp: 24, feels: 25, hum: 84, wind: 5.0, code: 61, max: 26, min: 21, pop: 80 } },
  { id: "daejeon", name: "대전", lat: 36.3504, lon: 127.3845,
    mock: { temp: 22, feels: 21, hum: 60, wind: 1.7, code: 3,  max: 25, min: 15, pop: 30 } },
  { id: "gwangju", name: "광주", lat: 35.1595, lon: 126.8526,
    mock: { temp: 25, feels: 26, hum: 72, wind: 2.6, code: 80, max: 27, min: 18, pop: 60 } },
  { id: "incheon", name: "인천", lat: 37.4563, lon: 126.7052,
    mock: { temp: 21, feels: 20, hum: 74, wind: 4.3, code: 45, max: 23, min: 17, pop: 20 } },
  { id: "suwon",   name: "수원", lat: 37.2636, lon: 127.0286,
    mock: { temp: 24, feels: 24, hum: 52, wind: 1.9, code: 1,  max: 27, min: 15, pop: 10 } }
];

// ---------- 3. 앱 상태 ----------
const state = {
  city: CITIES[0],          // 현재 지역
  data: null,               // Open-Meteo 형식의 날씨 데이터
  mode: "live",             // live: 실제 API, mock: 모의 데이터
  unit: loadJSON("weather-unit", "C") === "F" ? "F" : "C",
  favorites: loadJSON("weather-favorites", []),
  source: "",
  fetchedAt: null,
  requestId: 0              // 늦게 도착한 이전 응답을 무시하기 위한 번호
};
if (!Array.isArray(state.favorites)) state.favorites = [];
// 기본 도시는 현재 목록의 이름으로 표시 (도시명이 바뀌어도 즐겨찾기에 반영)
state.favorites = state.favorites.map((f) => {
  const c = CITIES.find((c) => c.id === f.id);
  return c ? { ...f, name: c.name } : f;
});

// ---------- 4. 표시 형식 ----------
function fmtTemp(c) {
  if (c == null || !Number.isFinite(c)) return "—";
  return Math.round(state.unit === "F" ? c * 9 / 5 + 32 : c) + "°";
}
const fmtNum = (v, unit) => (v == null ? "—" : v + unit);

// 로컬 시각을 Open-Meteo와 같은 "YYYY-MM-DDTHH:MM" 형식으로
function isoLocal(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ---------- 5. 모의 데이터 생성 (API와 같은 구조) ----------
function mockWeather(city) {
  const m = city.mock;
  const now = new Date();
  now.setMinutes(0, 0, 0);

  // 24시간 기온: 14시 최고, 02시 최저인 코사인 곡선
  const mid = (m.max + m.min) / 2, amp = (m.max - m.min) / 2, rainy = m.code >= 51;
  const hours = Array.from({ length: 24 }, (_, i) => {
    const d = new Date(now);
    d.setHours(now.getHours() + i);
    return d;
  });

  // 7일 예보: 오늘 값을 기준으로 변화를 준 학습용 패턴
  const shift = [0, 1, -1, 2, 0, -2, 1];
  const days = shift.map((_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() + i);
    return isoLocal(d).slice(0, 10);
  });

  return {
    current: {
      time: isoLocal(now),
      temperature_2m: m.temp, apparent_temperature: m.feels,
      relative_humidity_2m: m.hum, wind_speed_10m: m.wind, weather_code: m.code
    },
    hourly: {
      time: hours.map(isoLocal),
      temperature_2m: hours.map((d) => Math.round((mid + amp * Math.cos((d.getHours() - 14) / 12 * Math.PI)) * 10) / 10),
      precipitation_probability: hours.map((_, i) => (rainy ? 40 + (i * 17) % 50 : (i * 7) % 20)),
      weather_code: hours.map(() => m.code)
    },
    daily: {
      time: days,
      weather_code: [m.code, 1, 3, 61, 2, 0, 80],
      temperature_2m_max: shift.map((s) => m.max + s),
      temperature_2m_min: shift.map((s) => m.min + s),
      precipitation_probability_max: [m.pop, 10, 30, 80, 20, 0, 60]
    }
  };
}

// ---------- 6. API 통신 ----------
// 시간 제한(10초)과 오류 메시지 변환을 포함한 JSON 요청
async function getJSON(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`서버 응답 오류 (HTTP ${res.status})`);
    const json = await res.json();
    if (json.error) throw new Error(json.reason || "API 오류");
    return json;
  } catch (err) {
    if (err.name === "AbortError") throw new Error("요청 시간이 초과되었습니다 (10초)");
    if (err instanceof TypeError) throw new Error("네트워크에 연결할 수 없습니다");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// Open-Meteo 예보 API: 위도·경도로 현재/시간별/일별 날씨 조회
async function fetchWeather(city) {
  const params = new URLSearchParams({
    latitude: city.lat,
    longitude: city.lon,
    current: "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m",
    hourly: "temperature_2m,precipitation_probability,weather_code",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    timezone: "auto",
    forecast_days: "7",
    wind_speed_unit: "ms"
  });
  const json = await getJSON("https://api.open-meteo.com/v1/forecast?" + params);
  if (!json.current || !json.hourly || !json.daily) throw new Error("응답 형식이 올바르지 않습니다");
  return json;
}

// ---------- 7. 날씨 불러오기 ----------
async function loadWeather() {
  const id = ++state.requestId;

  // 모의 데이터 모드
  if (state.mode === "mock") {
    if (!state.city.mock) {
      state.data = null; render();
      showStatus("이 지역은 모의 데이터가 없습니다. ‘실제 날씨’ 모드를 선택하세요.", "error");
      return;
    }
    state.data = mockWeather(state.city);
    state.source = "교육용 모의 데이터 (실제 날씨 아님)";
    state.fetchedAt = new Date();
    render(); showResultInfo();
    return;
  }

  // 실제 API 모드
  showStatus(`${state.city.name} 날씨를 불러오는 중…`, "loading");
  $("source").textContent = "실제 API 조회 중";
  $("refreshBtn").disabled = true;
  try {
    const data = await fetchWeather(state.city);
    if (id !== state.requestId) return;            // 더 최근 요청이 있으면 무시
    state.data = data;
    state.source = "실시간 · Open-Meteo";
    state.fetchedAt = new Date();
    render(); showResultInfo();
  } catch (err) {
    if (id !== state.requestId) return;
    state.data = null; render();                   // 오래된 데이터를 현재 날씨처럼 보이지 않게
    showStatus("날씨를 가져오지 못했습니다: " + err.message, "error", true);
  } finally {
    if (id === state.requestId) $("refreshBtn").disabled = false;
  }
}

// 지역 변경 (기본 도시, 검색 결과, GPS, 즐겨찾기 공통)
function selectCity(city) {
  state.city = city;
  // 모의 데이터가 없는 지역(검색·GPS)은 실제 API 모드로 전환
  if (!city.mock && state.mode !== "live") {
    state.mode = "live";
    $("modeSelect").value = "live";
  }
  $("citySelect").value = CITIES.some((c) => c.id === city.id) ? city.id : "";
  loadWeather();
}

// ---------- 8. 화면 그리기 ----------
function render() {
  const empty = !state.data;
  $("weather").hidden = empty;
  $("emptyMsg").hidden = !empty;
  renderFavButton();
  if (empty) { $("source").textContent = "데이터 없음"; return; }

  const d = state.data, c = d.current, info = describe(c.weather_code);
  document.body.dataset.sky = info.sky;

  $("place").textContent = state.city.name;
  $("source").textContent = state.source;
  $("emoji").textContent = info.icon;
  $("temp").textContent = fmtTemp(c.temperature_2m);
  $("cond").textContent = info.text;
  $("hilo").textContent = `최고 ${fmtTemp(d.daily.temperature_2m_max[0])} · 최저 ${fmtTemp(d.daily.temperature_2m_min[0])}`;
  $("hum").textContent = fmtNum(c.relative_humidity_2m, "%");
  $("wind").textContent = fmtNum(c.wind_speed_10m, " m/s");
  $("feels").textContent = fmtTemp(c.apparent_temperature);

  renderHourly();
  renderDaily();
}

// 시간별 예보: 현재 시각부터 24시간 + SVG 기온 그래프 + 시간 카드
function renderHourly() {
  const h = state.data.hourly;
  const nowKey = (state.data.current.time || isoLocal(new Date())).slice(0, 13);
  // API는 오늘 0시부터 데이터를 주므로 현재 시각의 위치를 찾는다
  let start = h.time.findIndex((t) => t.slice(0, 13) >= nowKey);
  if (start < 0) start = 0;

  const rows = h.time.slice(start, start + 24).map((t, k) => ({
    time: t,
    temp: h.temperature_2m[start + k],
    pop: h.precipitation_probability?.[start + k],
    code: h.weather_code?.[start + k]
  }));

  const graph = $("graph"), cards = $("hourly");
  graph.replaceChildren();
  cards.replaceChildren();
  const temps = rows.map((r) => r.temp).filter(Number.isFinite);
  if (!temps.length) {
    $("hourRange").textContent = "시간별 데이터가 없습니다.";
    return;
  }

  // 24시간 중 최고·최저 기온 찾기
  const max = Math.max(...temps), min = Math.min(...temps);
  const maxRow = rows.find((r) => r.temp === max), minRow = rows.find((r) => r.temp === min);
  $("hourRange").textContent =
    `24시간 최고 ${fmtTemp(max)} (${maxRow.time.slice(11, 13)}시) · 최저 ${fmtTemp(min)} (${minRow.time.slice(11, 13)}시)`;

  // SVG 그래프: 패널의 실제 너비로 좌표를 잡아 글자 크기가 일정하게 유지됨
  const W = Math.max(280, graph.clientWidth || 500), H = 160, padX = 22;
  const step = W < 420 ? 6 : 4;   // 좁은 화면은 6시간, 넓은 화면은 4시간 간격 표시
  const svg = svgEl(graph, "svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "24시간 기온 그래프" });
  const x = (i) => padX + i * (W - padX * 2) / Math.max(1, rows.length - 1);
  const y = (t) => 26 + (max - t) / ((max - min) || 1) * (H - 56);
  const pts = rows.map((r, i) => (Number.isFinite(r.temp) ? [x(i), y(r.temp)] : null));

  svgEl(svg, "polyline", {
    points: pts.filter(Boolean).map((p) => p.join(",")).join(" "),
    fill: "none", stroke: "#2875da", "stroke-width": 3, "stroke-linejoin": "round"
  });
  rows.forEach((r, i) => {
    const p = pts[i];
    if (!p || (i % step !== 0 && i !== rows.length - 1)) return;
    svgEl(svg, "circle", { cx: p[0], cy: p[1], r: 3.5, fill: "#fff", stroke: "#2875da", "stroke-width": 2 });
    svgEl(svg, "text", { x: p[0], y: p[1] - 10, "text-anchor": "middle", "font-size": 12, fill: "#334861", "font-weight": 600 }, fmtTemp(r.temp));
    svgEl(svg, "text", { x: p[0], y: H - 4, "text-anchor": "middle", "font-size": 11, fill: "#8296ad" }, Number(r.time.slice(11, 13)) + "시");
  });

  // 시간 카드 (가로 스크롤)
  rows.forEach((r, i) => {
    const box = el(cards, "div", "hour");
    el(box, "small", null, i === 0 ? "지금" : r.time.slice(11, 16));
    el(box, "div", "i", describe(r.code).icon);
    el(box, "strong", null, fmtTemp(r.temp));
    el(box, "small", "p", "강수 " + (r.pop == null ? "—" : r.pop + "%"));
  });
}

// 7일 예보: 요일 · 아이콘 · 💧강수확률 · 최저 · 기온 막대 · 최고
function renderDaily() {
  const d = state.data.daily, root = $("daily");
  root.replaceChildren();
  const lows = d.temperature_2m_min.filter(Number.isFinite);
  const highs = d.temperature_2m_max.filter(Number.isFinite);
  const wMin = Math.min(...lows), wMax = Math.max(...highs), span = (wMax - wMin) || 1;
  const names = ["일", "월", "화", "수", "목", "금", "토"];

  d.time.forEach((t, i) => {
    const date = new Date(t + "T00:00");
    const lo = d.temperature_2m_min[i], hi = d.temperature_2m_max[i];
    const pop = d.precipitation_probability_max?.[i];
    const info = describe(d.weather_code[i]);

    const row = el(root, "div", "day");
    el(row, "strong", null, i === 0 ? "오늘" : `${names[date.getDay()]} ${date.getDate()}`);
    el(row, "span", null, info.icon).title = info.text;
    el(row, "span", "pop", pop == null ? "" : "💧" + pop + "%");
    el(row, "span", "lo", fmtTemp(lo));
    const fill = el(el(row, "div", "bar"), "i");
    if (Number.isFinite(lo) && Number.isFinite(hi)) {
      fill.style.left = ((lo - wMin) / span) * 100 + "%";
      fill.style.width = Math.max(4, ((hi - lo) / span) * 100) + "%";
    }
    el(row, "strong", "hi", fmtTemp(hi));
  });
}

// 조회 결과 안내: 데이터 종류 · 조회 시각 · 지역 시간대
function showResultInfo() {
  if (state.mode === "mock") {
    showStatus("실제 현재 날씨가 아닌 실습용 데이터입니다.", "info");
    return;
  }
  const time = state.fetchedAt.toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  showStatus(`조회 시각: ${time} / 지역 시간대: ${state.data.timezone || "—"}`, "info");
}

// ---------- 9. 상태 메시지 ----------
function showStatus(msg, type = "info", retry = false) {
  const box = $("status");
  box.className = "status " + type;
  box.hidden = false;
  box.replaceChildren();
  el(box, "span", null, msg);
  if (retry) {
    const b = el(box, "button", "btn", "다시 시도");
    b.type = "button";
    b.onclick = loadWeather;
  }
}
function hideStatus() { $("status").hidden = true; }

// ---------- 10. 즐겨찾기 (localStorage) ----------
const isFav = (city) => state.favorites.some((f) => f.id === city.id);

function saveFavorites() {
  if (!saveJSON("weather-favorites", state.favorites)) {
    showStatus("브라우저 저장소를 사용할 수 없어 이번 접속에서만 유지됩니다.", "info");
  }
}

// GPS 좌표 → 즐겨찾기 id (소수 둘째 자리 ≈ 1km 단위로 반올림해 같은 장소를 하나로 묶음)
const round2 = (v) => Math.round(v * 100) / 100;
const locationId = (lat, lon) => `loc-${round2(lat)},${round2(lon)}`;

// 현재 위치를 이름을 붙여 즐겨찾기에 저장
function saveCurrentLocation(c) {
  const id = locationId(c.lat, c.lon);
  const saved = state.favorites.find((f) => f.id === id);
  if (saved) {                       // 이미 저장된 위치면 그 항목으로 전환
    state.city = saved;
    render();
    return showStatus(`이미 ‘${saved.name}’(으)로 저장된 위치입니다.`, "info");
  }
  const input = prompt("즐겨찾기 이름을 입력하세요 (예: 집, 회사, 학교)", "내 위치");
  if (input === null) return;        // 취소
  const name = "📍 " + (input.trim() || "내 위치").replace(/^📍\s*/, "").slice(0, 20);
  const fav = { id, name, lat: round2(c.lat), lon: round2(c.lon) };
  state.favorites.push(fav);
  saveFavorites();
  state.city = fav;                  // 카드 이름도 저장한 이름으로
  renderFavorites();
  render();
  showStatus(`‘${name}’을(를) 즐겨찾기에 저장했습니다. 좌표는 이 브라우저에만 약 1km 단위로 저장됩니다.`, "info");
}

function toggleFavorite() {
  const c = state.city;
  if (c.id === "gps") return saveCurrentLocation(c);
  if (isFav(c)) state.favorites = state.favorites.filter((f) => f.id !== c.id);
  else state.favorites.push({ id: c.id, name: c.name, lat: c.lat, lon: c.lon });
  saveFavorites();
  renderFavorites();
  renderFavButton();
}

function renderFavButton() {
  const on = isFav(state.city), b = $("favBtn");
  b.textContent = on ? "★" : "☆";
  b.title = on ? "즐겨찾기 해제" : "즐겨찾기 추가";
  b.setAttribute("aria-label", b.title);
  b.setAttribute("aria-pressed", on);
}

function renderFavorites() {
  const root = $("favList");
  root.replaceChildren();
  if (!state.favorites.length) {
    el(root, "p", "empty", "날씨 카드의 ☆ 별표를 누르면 지역이 저장됩니다.");
    return;
  }
  state.favorites.forEach((f) => {
    const chip = el(root, "span", "chip");
    const open = el(chip, "button", null, f.name);
    open.type = "button";
    // 기본 도시는 모의 데이터가 있는 원본 객체로 연다
    open.onclick = () => selectCity(CITIES.find((c) => c.id === f.id) || f);
    const del = el(chip, "button", null, "✕");
    del.type = "button";
    del.setAttribute("aria-label", f.name + " 삭제");
    del.onclick = () => {
      state.favorites = state.favorites.filter((x) => x.id !== f.id);
      saveFavorites();
      renderFavorites();
      renderFavButton();
    };
  });
}

// ---------- 11. GPS 현재 위치 ----------
async function useMyLocation() {
  if (!("geolocation" in navigator)) return showStatus("이 브라우저는 위치 기능을 지원하지 않습니다.", "error");
  if (!window.isSecureContext) return showStatus("위치 기능은 HTTPS 또는 localhost(Live Server)에서만 사용할 수 있습니다.", "error");

  // 권한 상태를 먼저 확인 (지원하는 브라우저만)
  try {
    const perm = await navigator.permissions?.query({ name: "geolocation" });
    if (perm?.state === "denied") {
      return showStatus("위치 권한이 차단되어 있습니다. 주소창의 사이트 설정에서 위치를 허용하세요.", "error");
    }
  } catch { /* 권한 조회를 지원하지 않으면 바로 요청 */ }

  showStatus("현재 위치를 확인하는 중…", "loading");
  $("gpsBtn").disabled = true;
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      $("gpsBtn").disabled = false;
      const lat = +pos.coords.latitude.toFixed(4), lon = +pos.coords.longitude.toFixed(4);
      // 이미 즐겨찾기한 장소 근처면 그 항목으로 표시 (★ 상태)
      const saved = state.favorites.find((f) => f.id === locationId(lat, lon));
      selectCity(saved || { id: "gps", name: "📍 현재 위치", lat, lon });
    },
    (err) => {
      $("gpsBtn").disabled = false;
      const msg = { 1: "위치 권한이 거부되었습니다.", 2: "위치를 확인할 수 없습니다.", 3: "위치 확인 시간이 초과되었습니다." }[err.code];
      showStatus(msg || "위치 조회 실패: " + err.message, "error");
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
  );
}

// ---------- 12. 도시 검색 (Open-Meteo Geocoding API) ----------
async function searchCity(e) {
  e.preventDefault();
  const q = $("searchInput").value.trim(), root = $("searchResults");
  if (q.length < 2) return showStatus("도시 이름을 2글자 이상 입력하세요.", "info");

  $("searchBtn").disabled = true;
  root.replaceChildren();
  el(root, "p", "empty", "검색 중…");
  try {
    const url = "https://geocoding-api.open-meteo.com/v1/search?" +
      new URLSearchParams({ name: q, count: 8, language: "ko", format: "json" });
    const json = await getJSON(url);
    root.replaceChildren();
    if (!json.results?.length) {
      el(root, "p", "empty", `‘${q}’ 검색 결과가 없습니다.`);
      return;
    }
    json.results.forEach((r) => {
      const b = el(root, "button", null, [r.name, r.admin1, r.country].filter(Boolean).join(" · "));
      b.type = "button";
      b.onclick = () => {
        root.replaceChildren();
        $("searchInput").value = "";
        selectCity({ id: "geo-" + r.id, name: r.name, lat: r.latitude, lon: r.longitude });
      };
    });
  } catch (err) {
    root.replaceChildren();
    showStatus("도시 검색 실패: " + err.message, "error");
  } finally {
    $("searchBtn").disabled = false;
  }
}

// ---------- 13. 온도 단위 ----------
function setUnit(u) {
  state.unit = u;
  saveJSON("weather-unit", u);
  $("unitSelect").value = u;
  if (state.data) render();   // 다시 조회하지 않고 화면만 변환
}

// ---------- 14. 초기화 ----------
function init() {
  const sel = $("citySelect");
  const other = new Option("— 검색·현재 위치 —", "");
  other.hidden = true;
  sel.add(other);
  CITIES.forEach((c) => sel.add(new Option(c.name, c.id)));
  sel.value = state.city.id;
  sel.addEventListener("change", () => {
    const c = CITIES.find((c) => c.id === sel.value);
    if (c) selectCity(c);
  });

  $("modeSelect").value = state.mode;
  $("modeSelect").addEventListener("change", (e) => { state.mode = e.target.value; loadWeather(); });
  $("refreshBtn").addEventListener("click", loadWeather);
  $("gpsBtn").addEventListener("click", useMyLocation);
  $("favBtn").addEventListener("click", toggleFavorite);
  $("searchForm").addEventListener("submit", searchCity);
  $("unitSelect").addEventListener("change", (e) => setUnit(e.target.value));

  // 창 크기가 바뀌면 그래프를 새 너비로 다시 그림 (반응형)
  let lastWidth = 0;
  new ResizeObserver(([entry]) => {
    const w = Math.round(entry.contentRect.width);
    if (state.data && w && w !== lastWidth) { lastWidth = w; renderHourly(); }
  }).observe($("graph"));

  setUnit(state.unit);
  renderFavorites();
  loadWeather();
}

init();
