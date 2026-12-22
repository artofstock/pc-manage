"use strict";

/* ---------------- IndexedDB ---------------- */
const DB_NAME = "pc_management";
const DB_VERSION = 1;
let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains("pcs")) {
        db.createObjectStore("pcs", { keyPath: "pc_id" });
      }
      if (!db.objectStoreNames.contains("repairs")) {
        const store = db.createObjectStore("repairs", { keyPath: "repair_id", autoIncrement: true });
        store.createIndex("pc_id", "pc_id", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(storeName, mode) {
  const db = await openDB();
  return db.transaction(storeName, mode).objectStore(storeName);
}

async function getPC(pcId) {
  const store = await tx("pcs", "readonly");
  return new Promise((resolve, reject) => {
    const r = store.get(pcId);
    r.onsuccess = () => resolve(r.result || null);
    r.onerror = () => reject(r.error);
  });
}

async function putPC(pc) {
  const store = await tx("pcs", "readwrite");
  return new Promise((resolve, reject) => {
    const r = store.put(pc);
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
  });
}

async function getAllPCs() {
  const store = await tx("pcs", "readonly");
  return new Promise((resolve, reject) => {
    const r = store.getAll();
    r.onsuccess = () => resolve(r.result || []);
    r.onerror = () => reject(r.error);
  });
}

async function addRepair(rep) {
  const store = await tx("repairs", "readwrite");
  return new Promise((resolve, reject) => {
    const r = store.add(rep);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function getRepairsForPC(pcId) {
  const store = await tx("repairs", "readonly");
  return new Promise((resolve, reject) => {
    const idx = store.index("pc_id");
    const r = idx.getAll(pcId);
    r.onsuccess = () => resolve((r.result || []).sort((a, b) => (a.repair_date < b.repair_date ? 1 : -1)));
    r.onerror = () => reject(r.error);
  });
}

async function getAllRepairs() {
  const store = await tx("repairs", "readonly");
  return new Promise((resolve, reject) => {
    const r = store.getAll();
    r.onsuccess = () => resolve(r.result || []);
    r.onerror = () => reject(r.error);
  });
}

async function deleteRepair(repairId) {
  const store = await tx("repairs", "readwrite");
  return new Promise((resolve, reject) => {
    const r = store.delete(repairId);
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
  });
}

/* PC와 그 점검이력을 한 번에 삭제 */
async function deletePC(pcId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(["pcs", "repairs"], "readwrite");
    t.objectStore("pcs").delete(pcId);
    const repairs = t.objectStore("repairs");
    const req = repairs.index("pc_id").getAllKeys(pcId);
    req.onsuccess = () => req.result.forEach((k) => repairs.delete(k));
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

/* ---------------- 유틸 ---------------- */
/* 폰의 현지 날짜. toISOString()은 UTC라서 한국에서 오전 9시 전에는 전날이 나온다. */
const todayStr = () => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const nowStr = () => new Date().toISOString();
const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/* 앱 디자인에 맞춘 확인/입력 창. 확인: true(입력 창이면 입력값), 취소: null */
function ask({ title, message = "", ok = "확인", danger = false, input = false, placeholder = "" }) {
  const dlg = $("#askDialog");
  const field = $("#askInput");
  $("#askTitle").textContent = title;
  $("#askMessage").textContent = message;
  $("#askMessage").classList.toggle("hidden", !message);
  field.classList.toggle("hidden", !input);
  field.value = "";
  field.placeholder = placeholder;
  $("#askOk").textContent = ok;
  $("#askOk").className = "btn " + (danger ? "danger" : "primary");
  dlg.returnValue = "";
  return new Promise((resolve) => {
    dlg.querySelector("form").onsubmit = () => { dlg.returnValue = "ok"; };
    $("#askCancel").onclick = () => dlg.close("");
    dlg.onclose = () => resolve(dlg.returnValue === "ok" ? (input ? field.value.trim() : true) : null);
    $("#askOk").value = "ok";
    dlg.showModal();
    (input ? field : $("#askCancel")).focus();
  });
}

/* innerHTML에 넣는 값은 반드시 이 함수를 거친다 (QR 내용은 외부 입력) */
const esc = (v) => String(v ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast._h);
  toast._h = setTimeout(() => t.classList.remove("show"), 2200);
}

function csvEscape(v) {
  if (v === null || v === undefined) v = "";
  v = String(v);
  if (/[",\r\n]/.test(v)) v = '"' + v.replace(/"/g, '""') + '"';
  return v;
}

function downloadText(filename, text) {
  const blob = new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = el("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* QR 해석: 신형 'PCM2|값|값|...' 과 구형 JSON 라벨을 모두 지원 */
const QR_FIELDS = ["id", "host", "ip", "sn", "gw", "dns", "ipm", "mac", "os", "bld",
  "osdate", "cpu", "mem", "hdd", "dom", "reg", "chk"];

function parseQr(text) {
  text = (text || "").trim();
  if (text.startsWith("PCM2|")) {
    const parts = text.split("|").slice(1);
    const p = {};
    QR_FIELDS.forEach((k, i) => (p[k] = parts[i] || ""));
    return p;
  }
  const p = JSON.parse(text); // 구형 라벨(JSON)
  if (!p || typeof p !== "object") throw new Error("not a label");
  if (p.id) p.id = String(p.id);
  return p;
}

function decodeIpMode(v) {
  if (v === "D") return "DHCP(자동)";
  if (v === "S") return "고정 IP";
  return v || "";
}
function decodeDomain(v) {
  if (!v) return "";
  if (v.startsWith("D:")) return "도메인: " + v.slice(2);
  if (v.startsWith("W:")) return "작업그룹: " + v.slice(2);
  return v;
}

/* QR payload -> PC 레코드 매핑 */
function payloadToPC(p) {
  return {
    pc_id: p.id,
    hostname: p.host || "",
    ip: p.ip || "",
    subnet: p.sn || "",
    gateway: p.gw || "",
    dns: (p.dns || "").replace(/,/g, ", "),
    ip_mode: decodeIpMode(p.ipm),
    mac: p.mac || "",
    os: p.os || "",
    os_build: p.bld || "",
    os_install_date: p.osdate || "",
    cpu: p.cpu || "",
    memory: p.mem || "",
    storage: p.hdd || "",
    domain: decodeDomain(p.dom),
    location: "",
    registered_date: p.reg || todayStr(),
    last_check_date: p.chk || todayStr(),
    notes: "",
    updated_at: nowStr(),
  };
}

/* ---------------- 탭 전환 ---------------- */
function showTab(name) {
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === "tab-" + name));
  document.querySelectorAll(".tabbar button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  if (name === "list") renderList();
  if (name !== "scan") stopScanner();
}
document.querySelectorAll(".tabbar button").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));

/* ---------------- 스캔 ---------------- */
let html5QrCode = null;
let scanning = false;

async function startScanner() {
  if (scanning) return;
  const region = $("#reader");
  region.innerHTML = "";
  html5QrCode = new Html5Qrcode("reader");
  scanning = true;
  $("#scanStartBtn").classList.add("hidden");
  $("#scanStopBtn").classList.remove("hidden");
  try {
    await html5QrCode.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 240, height: 240 } },
      onScanSuccess,
      () => {}
    );
  } catch (err) {
    toast("카메라를 시작할 수 없습니다: " + err);
    scanning = false;
    $("#scanStartBtn").classList.remove("hidden");
    $("#scanStopBtn").classList.add("hidden");
  }
}

async function stopScanner() {
  if (!scanning || !html5QrCode) return;
  try {
    await html5QrCode.stop();
    html5QrCode.clear();
  } catch (e) {}
  scanning = false;
  $("#scanStartBtn").classList.remove("hidden");
  $("#scanStopBtn").classList.add("hidden");
}

let handlingScan = false;
async function onScanSuccess(decodedText) {
  if (handlingScan) return; // 카메라가 멈추기 전에 같은 QR이 여러 번 인식되는 것을 방지
  handlingScan = true;
  try {
    await processScan(decodedText);
  } catch (e) {
    toast("저장 중 오류: " + e);
  } finally {
    handlingScan = false;
  }
}

async function processScan(decodedText) {
  await stopScanner();
  let payload;
  try {
    payload = parseQr(decodedText);
  } catch (e) {
    toast("QR 내용을 해석할 수 없습니다");
    return;
  }
  if (!payload.id) {
    toast("PC 식별자가 없는 QR입니다");
    return;
  }
  await handleScannedPC(payload.id, payload);
}

async function handleScannedPC(pcId, payload) {
  const existing = await getPC(pcId);
  if (!existing) {
    const pc = payloadToPC(payload);
    await putPC(pc);
    toast(`신규 PC 등록됨: ${pcId}`);
    renderScanResult(pc, true);
  } else {
    // 기존 PC: 비어 있던 항목만 새 라벨 정보로 보충 (예: 구형 라벨 → 신형 라벨 재부착)
    const fresh = payloadToPC(payload);
    let changed = false;
    Object.keys(fresh).forEach((k) => {
      if (["registered_date", "last_check_date", "updated_at", "location", "notes", "pc_id"].includes(k)) return;
      if (!existing[k] && fresh[k]) { existing[k] = fresh[k]; changed = true; }
    });
    if (changed) { existing.updated_at = nowStr(); await putPC(existing); toast("라벨의 새 정보로 보충했습니다"); }
    renderScanResult(existing, false);
  }
}

function makeClientId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return "cid-" + Date.now() + "-" + Math.random().toString(16).slice(2);
}

function fieldRow(label, value) {
  const row = el("div", "field-row");
  row.appendChild(el("span", "field-label", label));
  row.appendChild(el("span", "field-value", value || "-"));
  return row;
}

function renderScanResult(pc, isNew) {
  const box = $("#scanResult");
  box.innerHTML = "";
  box.classList.remove("hidden");
  box.appendChild(el("div", "badge", isNew ? "새로 등록했습니다" : "등록된 PC입니다"));
  box.appendChild(el("h3", null, pc.pc_id));
  const info = el("div", "card");
  info.appendChild(fieldRow("호스트", pc.hostname));
  info.appendChild(fieldRow("IP", pc.ip + (pc.ip_mode ? ` (${pc.ip_mode})` : "")));
  info.appendChild(fieldRow("MAC", pc.mac));
  info.appendChild(fieldRow("OS", pc.os + (pc.os_build ? ` ${pc.os_build}` : "")));
  info.appendChild(fieldRow("CPU", pc.cpu));
  info.appendChild(fieldRow("메모리/저장", [pc.memory, pc.storage].filter(Boolean).join(" / ")));
  info.appendChild(fieldRow("최근 점검일", pc.last_check_date));
  box.appendChild(info);

  const form = el("div", "card");
  form.innerHTML = `
    <h4>점검/수리 기록</h4>
    <label>점검일 <input type="date" id="rep_date" value="${todayStr()}"></label>
    <label>고장/점검 내용 <textarea id="rep_issue" rows="2" placeholder="예: 부팅 불가, 정기점검 등"></textarea></label>
    <label>조치 내용 <textarea id="rep_action" rows="2" placeholder="예: SSD 교체, 먼지 청소 등"></textarea></label>
    <label>담당자 <input type="text" id="rep_tech" placeholder="담당자명"></label>
    <button class="btn primary" id="rep_save" style="margin-top:18px">기록 저장</button>
  `;
  box.appendChild(form);
  box.scrollIntoView({ block: "start" });

  $("#rep_tech").value = localStorage.getItem("pcm_technician") || "";
  $("#rep_save").addEventListener("click", async () => {
    if (!$("#rep_issue").value.trim() && !$("#rep_action").value.trim()) {
      toast("점검 내용이나 조치 내용을 입력하세요");
      return;
    }
    $("#rep_save").disabled = true; // 두 번 눌러 중복 저장되는 것을 방지
    const rep = {
      pc_id: pc.pc_id,
      repair_date: $("#rep_date").value || todayStr(),
      issue: $("#rep_issue").value.trim(),
      action: $("#rep_action").value.trim(),
      technician: $("#rep_tech").value.trim(),
      source: "phone",
      client_id: makeClientId(),
    };
    try {
      await addRepair(rep);
      // 이 화면을 연 뒤 목록 탭에서 수정했을 수 있으므로 최신 정보를 다시 읽는다
      const latest = (await getPC(pc.pc_id)) || pc;
      if (rep.repair_date > (latest.last_check_date || "")) latest.last_check_date = rep.repair_date;
      latest.updated_at = nowStr();
      await putPC(latest);
    } catch (e) {
      $("#rep_save").disabled = false;
      toast("저장하지 못했습니다: " + e);
      return;
    }
    localStorage.setItem("pcm_technician", rep.technician);
    toast("점검 기록이 저장되었습니다");
    box.classList.add("hidden");
  });
}

$("#scanStartBtn").addEventListener("click", startScanner);
$("#scanStopBtn").addEventListener("click", stopScanner);

/* 수동 입력(QR 인식 불가 시) */
$("#manualBtn").addEventListener("click", async () => {
  const id = await ask({ title: "자산번호 입력", message: "라벨에 적힌 자산번호를 입력하세요.", input: true, placeholder: "예: HOME_PC-2026-001", ok: "찾기" });
  if (!id) return;
  const existing = await getPC(id);
  if (existing) {
    renderScanResult(existing, false);
  } else {
    if (!(await ask({ title: "등록되지 않은 PC입니다", message: `${id}를 새로 등록할까요?`, ok: "새로 등록" }))) return;
    const pc = {
      pc_id: id, hostname: "", ip: "", subnet: "", os: "",
      os_install_date: "", cpu: "", memory: "", storage: "",
      location: "", registered_date: todayStr(), last_check_date: todayStr(),
      notes: "", updated_at: nowStr(),
    };
    await putPC(pc);
    toast("등록했습니다. 나머지 정보는 목록에서 수정할 수 있습니다.");
    renderScanResult(pc, true);
  }
});

/* ---------------- 목록 ---------------- */
async function renderList() {
  const listEl = $("#pcList");
  const q = ($("#searchBox").value || "").trim().toLowerCase();
  const pcs = (await getAllPCs()).sort((a, b) => (a.pc_id > b.pc_id ? 1 : -1));
  listEl.innerHTML = ""; // 데이터를 읽은 뒤에 비워야 빠르게 검색할 때 목록이 겹치지 않는다
  const filtered = q
    ? pcs.filter((p) =>
        [p.pc_id, p.hostname, p.ip, p.location].some((v) => (v || "").toLowerCase().includes(q))
      )
    : pcs;
  $("#pcCount").textContent = q ? `${pcs.length}대 중 ${filtered.length}대` : `${pcs.length}대`;
  if (filtered.length === 0) {
    listEl.appendChild(el("p", "empty", q ? "검색 결과가 없습니다." : "아직 등록된 PC가 없습니다. 스캔 탭에서 라벨을 스캔해 보세요."));
    return;
  }
  filtered.forEach((pc) => {
    const item = el("button", "list-item");
    item.innerHTML = `
      <div class="li-title">${esc(pc.pc_id)} <span class="muted">${esc(pc.hostname)}</span></div>
      <div class="li-sub">${esc(pc.ip || "-")}, 점검일 ${esc(pc.last_check_date || "-")}${pc.location ? ", " + esc(pc.location) : ""}</div>
    `;
    item.addEventListener("click", () => openDetail(pc.pc_id));
    listEl.appendChild(item);
  });
}
$("#searchBox").addEventListener("input", renderList);

async function openDetail(pcId) {
  const pc = await getPC(pcId);
  const repairs = await getRepairsForPC(pcId);
  const modal = $("#detailModal");
  const body = $("#detailBody");
  body.innerHTML = "";
  body.appendChild(el("h3", null, pc.pc_id));
  const info = el("div", "card");
  [
    ["호스트", pc.hostname], ["IP", pc.ip], ["IP 할당", pc.ip_mode], ["서브넷", pc.subnet],
    ["게이트웨이", pc.gateway], ["DNS", pc.dns], ["MAC", pc.mac], ["도메인/작업그룹", pc.domain],
    ["OS", pc.os], ["OS 빌드", pc.os_build],
    ["OS 설치일", pc.os_install_date], ["CPU", pc.cpu], ["메모리", pc.memory],
    ["저장장치", pc.storage], ["위치", pc.location], ["등록일", pc.registered_date],
    ["최근 점검일", pc.last_check_date], ["비고", pc.notes],
  ].forEach(([l, v]) => info.appendChild(fieldRow(l, v)));
  body.appendChild(info);

  const editBtn = el("button", "btn", "정보 수정");
  editBtn.addEventListener("click", () => openEditForm(pc));
  body.appendChild(editBtn);

  editBtn.style.marginBottom = "26px";
  body.appendChild(el("h4", null, `점검/수리 이력 ${repairs.length}건`));
  if (repairs.length === 0) {
    body.appendChild(el("p", "muted", "점검 이력이 없습니다."));
  } else {
    repairs.forEach((r) => {
      const c = el("div", "card");
      c.innerHTML = `<div class="li-title">${esc(r.repair_date)} <span class="muted">${esc(r.technician)}</span></div>
        <div class="li-sub">내용: ${esc(r.issue || "-")}</div>
        <div class="li-sub">조치: ${esc(r.action || "-")}</div>`;
      const delRep = el("button", "btn danger mini", "이력 삭제");
      delRep.addEventListener("click", async () => {
        if (!(await ask({ title: `${r.repair_date} 이력을 삭제할까요?`, message: "이 폰에서만 삭제됩니다. 사무실 PC로 이미 보낸 이력은 그대로 남습니다.", ok: "삭제", danger: true }))) return;
        await deleteRepair(r.repair_id);
        toast("이력이 삭제되었습니다");
        openDetail(pcId);
      });
      c.appendChild(delRep);
      body.appendChild(c);
    });
  }
  const delBtn = el("button", "btn danger", "이 PC 삭제");
  delBtn.addEventListener("click", async () => {
    if (!(await ask({ title: "이 PC를 삭제할까요?", message: `${pcId}와 점검이력 ${repairs.length}건을 이 폰에서 삭제합니다. 아직 보내지 않은 이력은 되살릴 수 없습니다.\n\n사무실 PC의 정보는 그대로 남습니다.`, ok: "삭제", danger: true }))) return;
    await deletePC(pcId);
    modal.classList.add("hidden");
    $("#scanResult").classList.add("hidden");
    toast("삭제되었습니다");
    renderList();
  });
  body.appendChild(delBtn);
  modal.classList.remove("hidden");
  modal.querySelector(".modal-inner").scrollTop = 0;
}

function openEditForm(pc) {
  const body = $("#detailBody");
  body.innerHTML = "";
  body.appendChild(el("h3", null, pc.pc_id + " 수정"));
  const fields = [
    ["hostname", "호스트"], ["ip", "IP"], ["ip_mode", "IP 할당"], ["subnet", "서브넷"],
    ["gateway", "게이트웨이"], ["dns", "DNS"], ["mac", "MAC"], ["domain", "도메인/작업그룹"],
    ["os", "OS"], ["os_build", "OS 빌드"], ["os_install_date", "OS 설치일"], ["cpu", "CPU"], ["memory", "메모리"],
    ["storage", "저장장치"], ["location", "위치/부서"], ["notes", "비고"],
  ];
  const form = el("div", "card");
  fields.forEach(([key, label]) => {
    const wrap = el("label");
    wrap.textContent = label + " ";
    const input = el("input");
    input.type = key.endsWith("_date") ? "date" : "text";
    input.id = "edit_" + key;
    input.value = pc[key] || "";
    wrap.appendChild(input);
    form.appendChild(wrap);
  });
  const saveBtn = el("button", "btn primary", "저장");
  saveBtn.addEventListener("click", async () => {
    fields.forEach(([key]) => (pc[key] = $("#edit_" + key).value.trim()));
    pc.updated_at = nowStr();
    await putPC(pc);
    toast("저장되었습니다");
    openDetail(pc.pc_id);
    renderList();
  });
  form.appendChild(saveBtn);
  body.appendChild(form);
}

const closeDetail = () => $("#detailModal").classList.add("hidden");
$("#detailClose").addEventListener("click", closeDetail);
$("#detailModal").addEventListener("click", (e) => { if (e.target.id === "detailModal") closeDetail(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#askDialog").open) closeDetail(); });

/* ---------------- 내보내기 ---------------- */
const PC_COLS = ["pc_id", "hostname", "ip", "subnet", "gateway", "dns", "ip_mode", "mac",
  "os", "os_build", "os_install_date", "cpu", "memory", "storage", "domain",
  "location", "registered_date", "last_check_date", "notes", "updated_at"];
const REPAIR_COLS = ["pc_id", "repair_date", "issue", "action", "technician", "source", "client_id"];

const toCsv = (cols, rows) =>
  [cols.join(","), ...rows.map((r) => cols.map((c) => csvEscape(r[c])).join(","))].join("\n");
const pcsFileName = () => `pcs_export_${todayStr()}.csv`;
const repairsFileName = () => `repairs_export_${todayStr()}.csv`;
const csvFile = (name, text) => new File(["\uFEFF" + text], name, { type: "text/csv" });

/* 파일 공유를 지원하는 폰에서만 '바로 보내기' 버튼 표시 */
if (navigator.canShare && navigator.canShare({ files: [csvFile("test.csv", "a")] })) {
  $("#shareBtn").classList.remove("hidden");
  $("#exportAllBtn").classList.remove("primary");
}
$("#shareBtn").addEventListener("click", async () => {
  try {
    const [pcs, reps] = await Promise.all([getAllPCs(), getAllRepairs()]);
    await navigator.share({
      title: "PC 점검 데이터",
      files: [csvFile(pcsFileName(), toCsv(PC_COLS, pcs)), csvFile(repairsFileName(), toCsv(REPAIR_COLS, reps))],
    });
  } catch (e) {
    if (e.name !== "AbortError") toast("보내기에 실패했습니다. 아래 버튼으로 파일을 저장하세요.");
  }
});

$("#exportPcsBtn").addEventListener("click", async () => {
  const pcs = await getAllPCs();
  downloadText(pcsFileName(), toCsv(PC_COLS, pcs));
  toast(`PC 목록 ${pcs.length}대를 저장했습니다`);
});

$("#exportRepairsBtn").addEventListener("click", async () => {
  const reps = await getAllRepairs();
  downloadText(repairsFileName(), toCsv(REPAIR_COLS, reps));
  toast(`점검이력 ${reps.length}건을 저장했습니다`);
});

$("#exportAllBtn").addEventListener("click", async () => {
  $("#exportPcsBtn").click();
  setTimeout(() => $("#exportRepairsBtn").click(), 400);
});

/* ---------------- Service worker 등록 ---------------- */
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

/* 저장 공간이 부족해도 브라우저가 데이터를 임의로 지우지 않도록 요청 */
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* 초기 렌더 */
renderList();
