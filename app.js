/**
 * ═══════════════════════════════════════════════════
 *  PALOMAR — app.js
 *  Sistema de gestión de cría de palomas
 *  Firebase Authentication + Firestore + Storage
 * ═══════════════════════════════════════════════════
 *
 *  CONFIGURACIÓN RÁPIDA:
 *  1. Ve a https://console.firebase.google.com
 *  2. Crea un proyecto o usa uno existente
 *  3. Activa Authentication → Email/Contraseña
 *  4. Activa Firestore Database (modo producción)
 *  5. Activa Storage
 *  6. Copia la configuración en firebaseConfig abajo
 */

// ═══════════════════════════════════════════════════
//  CONFIGURACIÓN DE FIREBASE
//  ⚠️  REEMPLAZA ESTOS VALORES CON LOS TUYOS
// ═══════════════════════════════════════════════════
 const firebaseConfig = {
    apiKey: "AIzaSyBQxjbI6EHmceO4a5mbHoT8l-Ogu1MFpnA",
    authDomain: "mi-palomar-eddf8.firebaseapp.com",
    projectId: "mi-palomar-eddf8",
    storageBucket: "mi-palomar-eddf8.firebasestorage.app",
    messagingSenderId: "233940439076",
    appId: "1:233940439076:web:0e91d60cee9508af25c8b1"
  };

// ─── Inicializar Firebase ───────────────────────────
firebase.initializeApp(firebaseConfig);
const auth    = firebase.auth();
const db      = firebase.firestore();
const storage = firebase.storage();

// ─── Estado global ──────────────────────────────────
let currentUser = null;
let filterSex   = "all";
let filterSexP  = "all";
let chartSexo   = null;
let chartMeses  = null;

// Persistencia de caché local
const cache = {
  reproductores: [],
  parejas:       [],
  crias:         [],
  pichones:      [],
  aparatos:      []
};

// ═══════════════════════════════════════════════════
//  UTILIDADES
// ═══════════════════════════════════════════════════

/** Oculta/muestra el loader global */
function setLoader(show) {
  document.getElementById("global-loader").style.display = show ? "flex" : "none";
}

/** Muestra una notificación toast */
function toast(msg, type = "success") {
  const container = document.getElementById("toast-container");
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.innerHTML = `<span>${type === "success" ? "✓" : "✕"}</span>${msg}`;
  container.appendChild(el);
  setTimeout(() => {
    el.classList.add("toast-out");
    setTimeout(() => el.remove(), 300);
  }, 3200);
}

/** Devuelve la ruta base de Firestore para el usuario actual */
function userPath(collection) {
  return db.collection("usuarios").doc(currentUser.uid).collection(collection);
}

/** Formatea una fecha ISO a DD/MM/YYYY */
function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleDateString("es-ES");
}

/** Convierte un File a base64 */
function fileToBase64(file) {
  return new Promise((res, rej) => {
    const reader = new FileReader();
    reader.onload = () => res(reader.result);
    reader.onerror = rej;
    reader.readAsDataURL(file);
  });
}

/** Etiqueta de sexo HTML */
function sexBadge(sexo) {
  const map = {
    macho:       { cls: "sex-macho",       label: "♂ Macho"    },
    hembra:      { cls: "sex-hembra",      label: "♀ Hembra"   },
    desconocido: { cls: "sex-desconocido", label: "? Sin determinar" }
  };
  const s = map[sexo] || map.desconocido;
  return `<span class="card-sex ${s.cls}">${s.label}</span>`;
}

/** Imagen de paloma o placeholder */
function birdImg(url, alt = "", size = "card") {
  if (url) {
    if (size === "avatar") {
      return `<div class="pair-bird-img"><img src="${url}" alt="${alt}" /></div>`;
    }
    return `<div class="card-img"><img src="${url}" alt="${alt}" /></div>`;
  }
  return size === "avatar"
    ? `<div class="pair-bird-img">🕊️</div>`
    : `<div class="card-img-placeholder">🕊️</div>`;
}

// ═══════════════════════════════════════════════════
//  MODAL Y CONFIRMACIÓN
// ═══════════════════════════════════════════════════

function openModal(title, bodyHTML) {
  document.getElementById("modal-title").textContent = title;
  document.getElementById("modal-body").innerHTML = bodyHTML;
  document.getElementById("modal-overlay").classList.remove("hidden");
}
function closeModal() {
  document.getElementById("modal-overlay").classList.add("hidden");
  document.getElementById("modal-body").innerHTML = "";
}

function confirmAction(message) {
  return new Promise((resolve) => {
    document.getElementById("confirm-message").textContent = message;
    document.getElementById("confirm-overlay").classList.remove("hidden");

    const ok     = document.getElementById("confirm-ok");
    const cancel = document.getElementById("confirm-cancel");
    const close  = document.getElementById("confirm-close");

    const cleanup = (result) => {
      document.getElementById("confirm-overlay").classList.add("hidden");
      resolve(result);
      ok.onclick = cancel.onclick = close.onclick = null;
    };
    ok.onclick     = () => cleanup(true);
    cancel.onclick = () => cleanup(false);
    close.onclick  = () => cleanup(false);
  });
}

// ═══════════════════════════════════════════════════
//  SUBIDA DE IMAGEN A FIREBASE STORAGE
// ═══════════════════════════════════════════════════

/**
 * Sube una imagen a Firebase Storage y devuelve la URL de descarga.
 * @param {File} file - Archivo de imagen
 * @param {string} folder - Carpeta destino (ej: "reproductores")
 * @param {string} [id] - ID del documento para nombrar el archivo
 * @returns {Promise<string>} URL pública de la imagen
 */
async function uploadImage(file, folder, id = Date.now().toString()) {
  const ext  = file.name.split(".").pop();
  const path = `usuarios/${currentUser.uid}/${folder}/${id}.${ext}`;
  const ref  = storage.ref(path);
  await ref.put(file);
  return await ref.getDownloadURL();
}

// ═══════════════════════════════════════════════════
//  AUTENTICACIÓN
// ═══════════════════════════════════════════════════

document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn     = document.getElementById("login-btn");
  const spinner = btn.querySelector(".btn-spinner");
  const text    = btn.querySelector(".btn-text");
  const errDiv  = document.getElementById("login-error");

  errDiv.classList.add("hidden");
  spinner.classList.remove("hidden");
  text.textContent = "Entrando…";
  btn.disabled = true;

  const email    = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;

  try {
    await auth.signInWithEmailAndPassword(email, password);
    // onAuthStateChanged manejará el resto
  } catch (err) {
    const messages = {
      "auth/user-not-found":    "No existe una cuenta con ese correo.",
      "auth/wrong-password":    "Contraseña incorrecta.",
      "auth/invalid-email":     "Correo no válido.",
      "auth/too-many-requests": "Demasiados intentos. Espera un momento.",
      "auth/network-request-failed": "Error de red. Comprueba tu conexión."
    };
    errDiv.textContent = messages[err.code] || "Error al iniciar sesión.";
    errDiv.classList.remove("hidden");
  } finally {
    spinner.classList.add("hidden");
    text.textContent = "Entrar";
    btn.disabled = false;
  }
});

document.getElementById("logout-btn").addEventListener("click", async () => {
  const ok = await confirmAction("¿Cerrar sesión?");
  if (ok) {
    await auth.signOut();
    toast("Sesión cerrada.", "success");
  }
});

// ─── Observer de autenticación ───────────────────────
auth.onAuthStateChanged(async (user) => {
  setLoader(false);

  if (user) {
    currentUser = user;
    document.getElementById("login-screen").classList.add("hidden");
    document.getElementById("app").classList.remove("hidden");
    document.getElementById("user-email").textContent = user.email;
    await loadAllData();
  } else {
    currentUser = null;
    document.getElementById("app").classList.add("hidden");
    document.getElementById("login-screen").classList.remove("hidden");
  }
});

// ═══════════════════════════════════════════════════
//  NAVEGACIÓN
// ═══════════════════════════════════════════════════

document.querySelectorAll(".nav-item").forEach(item => {
  item.addEventListener("click", (e) => {
    e.preventDefault();
    const section = item.dataset.section;

    document.querySelectorAll(".nav-item").forEach(n => n.classList.remove("active"));
    item.classList.add("active");

    document.querySelectorAll(".section").forEach(s => {
      s.classList.add("hidden");
      s.classList.remove("active");
    });
    const target = document.getElementById(`section-${section}`);
    if (target) {
      target.classList.remove("hidden");
      target.classList.add("active");
    }

    // Cerrar sidebar en mobile
    closeSidebar();

    // Actualizar gráficos al cambiar a estadísticas
    if (section === "estadisticas") updateStats();
  });
});

// ─── Hamburger menu (mobile) ─────────────────────────
const hamburger     = document.getElementById("hamburger");
const sidebarEl     = document.getElementById("sidebar");
const sidebarOverlay = document.getElementById("sidebar-overlay");

hamburger.addEventListener("click", () => {
  sidebarEl.classList.toggle("open");
  sidebarOverlay.classList.toggle("hidden");
});
sidebarOverlay.addEventListener("click", closeSidebar);

function closeSidebar() {
  sidebarEl.classList.remove("open");
  sidebarOverlay.classList.add("hidden");
}

// ─── Cierre de modales ────────────────────────────────
document.getElementById("modal-close").addEventListener("click", closeModal);
document.getElementById("modal-overlay").addEventListener("click", (e) => {
  if (e.target === document.getElementById("modal-overlay")) closeModal();
});

// ═══════════════════════════════════════════════════
//  CARGA INICIAL DE DATOS Y TIEMPO (WIDGET CALASPARRA)
// ═══════════════════════════════════════════════════

async function loadWeather() {
  try {
    const res = await fetch("https://api.open-meteo.com/v1/forecast?latitude=38.232&longitude=-1.700&current_weather=true");
    const data = await res.json();
    if (data && data.current_weather) {
      const temp = data.current_weather.temperature;
      const speed = data.current_weather.windspeed;
      const code = data.current_weather.weathercode;
      
      document.getElementById("weather-temp").textContent = temp + "°C";
      if (document.getElementById("weather-wind")) {
        document.getElementById("weather-wind").innerHTML = `🌬️ ${speed} <span style="font-size:0.7rem;color:var(--text-secondary);">km/h</span>`;
      }
      
      let icon = "☀️";
      if (code >= 1 && code <= 3) icon = "⛅";
      else if (code >= 45 && code <= 48) icon = "🌫️";
      else if (code >= 51 && code <= 67) icon = "🌧️";
      else if (code >= 71 && code <= 77) icon = "❄️";
      else if (code >= 80 && code <= 82) icon = "🌦️";
      else if (code >= 95) icon = "⛈️";
      
      document.getElementById("weather-icon").textContent = icon;
    }
  } catch(e) {
    console.error("Error al cargar el tiempo:", e);
  }
}

async function loadAllData() {
  setLoader(true);
  try {
    await Promise.all([
      loadReproductores(),
      loadParejas(),
      loadCrias(),
      loadPichones(),
      loadAparatos(),
      loadWeather()
    ]);
    updateStats();
  } catch (err) {
    console.error("Error cargando datos:", err);
    toast("Error al cargar los datos.", "error");
  } finally {
    setLoader(false);
  }
}

// ═══════════════════════════════════════════════════
//  REPRODUCTORES
// ═══════════════════════════════════════════════════

async function loadReproductores() {
  const snap = await userPath("reproductores").orderBy("nombre").get();
  cache.reproductores = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  renderReproductores();
}

function renderReproductores() {
  const grid  = document.getElementById("reproductores-grid");
  const empty = document.getElementById("reproductores-empty");
  const list  = filterSex === "all"
    ? cache.reproductores
    : cache.reproductores.filter(r => r.sexo === filterSex);

  // Limpiar cards existentes (mantener el empty state en el DOM)
  grid.querySelectorAll(".pigeon-card").forEach(c => c.remove());

  if (list.length === 0) {
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  list.forEach(r => {
    const card = document.createElement("div");
    card.className = "pigeon-card";
    card.innerHTML = `
      ${birdImg(r.imagenUrl, r.nombre)}
      <div class="card-body">
        <div class="card-name" title="${r.nombre}">${r.nombre}</div>
        ${sexBadge(r.sexo)}
        ${r.notas ? `<div class="card-notes">${r.notas}</div>` : ""}
        <div class="card-actions">
          <button class="btn btn-icon" title="Ver Detalles e Historial" data-hist-rep="${r.id}">📊</button>
          <button class="btn btn-icon" title="Editar" data-edit-rep="${r.id}">✏️</button>
          <button class="btn btn-icon" title="Eliminar" data-del-rep="${r.id}">🗑️</button>
        </div>
      </div>`;
    grid.appendChild(card);
  });

  // Eventos de edición, borrado y detalle
  grid.querySelectorAll("[data-hist-rep]").forEach(btn =>
    btn.addEventListener("click", () => openReproductorDetail(btn.dataset.histRep)));
  grid.querySelectorAll("[data-edit-rep]").forEach(btn =>
    btn.addEventListener("click", () => openEditReproductor(btn.dataset.editRep)));
  grid.querySelectorAll("[data-del-rep]").forEach(btn =>
    btn.addEventListener("click", () => deleteReproductor(btn.dataset.delRep)));
}

// ─── Filtros reproductores ────────────────────────────
document.querySelectorAll(".filter-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".filter-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    filterSex = btn.dataset.filter;
    renderReproductores();
  });
});

// ─── Añadir reproductor ──────────────────────────────
document.getElementById("btn-add-reproductor").addEventListener("click", () => {
  openReproductorModal();
});

function openReproductorModal(rep = null) {
  const isEdit = !!rep;
  const html = `
    <div class="field-group">
      <label>Nombre / ID</label>
      <input type="text" id="rep-nombre" value="${isEdit ? rep.nombre : ""}" placeholder="Ej: Azul 001" required />
    </div>
    <div class="field-group">
      <label>Sexo</label>
      <select id="rep-sexo">
        <option value="macho"       ${isEdit && rep.sexo === "macho"       ? "selected" : ""}>Macho</option>
        <option value="hembra"      ${isEdit && rep.sexo === "hembra"      ? "selected" : ""}>Hembra</option>
        <option value="desconocido" ${isEdit && rep.sexo === "desconocido" ? "selected" : ""}>Sin determinar</option>
      </select>
    </div>
    <div class="field-group">
      <label>Imagen</label>
      <div class="img-upload-area" id="rep-upload-area">
        <input type="file" id="rep-imagen" accept="image/*" />
        <div class="img-upload-label">
          ${isEdit && rep.imagenUrl
            ? `<img src="${rep.imagenUrl}" class="img-preview" alt="preview" />`
            : "📷 Clic para seleccionar imagen"}
        </div>
      </div>
      <div class="upload-progress hidden" id="rep-progress"><div class="upload-progress-bar" id="rep-progress-bar" style="width:0%"></div></div>
    </div>
    <div class="field-group">
      <label>Notas</label>
      <textarea id="rep-notas" placeholder="Observaciones, historial de salud…">${isEdit ? rep.notas || "" : ""}</textarea>
    </div>
    <div class="modal-actions">
      <button class="btn btn-ghost" id="rep-cancel">Cancelar</button>
      <button class="btn btn-primary" id="rep-save">${isEdit ? "Guardar cambios" : "Añadir paloma"}</button>
    </div>`;

  openModal(isEdit ? "Editar reproductor" : "Nueva paloma reproductora", html);

  // Preview imagen antes de subir
  document.getElementById("rep-imagen").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const b64 = await fileToBase64(file);
    document.querySelector("#rep-upload-area .img-upload-label").innerHTML =
      `<img src="${b64}" class="img-preview" alt="preview" />`;
  });

  document.getElementById("rep-cancel").addEventListener("click", closeModal);
  document.getElementById("rep-save").addEventListener("click", () =>
    saveReproductor(isEdit ? rep.id : null));
}

async function saveReproductor(id = null) {
  const nombre = document.getElementById("rep-nombre").value.trim();
  const sexo   = document.getElementById("rep-sexo").value;
  const notas  = document.getElementById("rep-notas").value.trim();
  const file   = document.getElementById("rep-imagen").files[0];

  if (!nombre) { toast("El nombre es obligatorio.", "error"); return; }

  const btn = document.getElementById("rep-save");
  btn.disabled = true;
  btn.textContent = "Guardando…";

  try {
    let imagenUrl = null;

    // Si hay imagen nueva, subirla
    if (file) {
      const docId = id || db.collection("x").doc().id;
      document.getElementById("rep-progress").classList.remove("hidden");
      imagenUrl = await uploadImage(file, "reproductores", docId);
      document.getElementById("rep-progress-bar").style.width = "100%";
    }

    const data = { nombre, sexo, notas, updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
    if (imagenUrl) data.imagenUrl = imagenUrl;

    if (id) {
      await userPath("reproductores").doc(id).update(data);
      toast("Reproductor actualizado.", "success");
    } else {
      data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
      await userPath("reproductores").add(data);
      toast("Paloma añadida.", "success");
    }

    closeModal();
    await loadReproductores();
  } catch (err) {
    console.error("Error guardando reproductor:", err);
    toast("Error al guardar: " + err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

function openEditReproductor(id) {
  const rep = cache.reproductores.find(r => r.id === id);
  if (rep) openReproductorModal(rep);
}

async function deleteReproductor(id) {
  const rep = cache.reproductores.find(r => r.id === id);
  const ok  = await confirmAction(`¿Eliminar a "${rep?.nombre}"? Esta acción no se puede deshacer.`);
  if (!ok) return;

  try {
    await userPath("reproductores").doc(id).delete();
    // Intentar borrar imagen del Storage
    if (rep?.imagenUrl) {
      try { await storage.refFromURL(rep.imagenUrl).delete(); } catch (_) {}
    }
    toast("Reproductor eliminado.", "success");
    await loadReproductores();
  } catch (err) {
    console.error("Error eliminando reproductor:", err);
    toast("Error al eliminar.", "error");
  }
}

// ─── Reproductor Detalle ──────────────────────────────
function openReproductorDetail(id) {
  const rep = cache.reproductores.find(r => r.id === id);
  if (!rep) return;

  if (rep.imagenUrl) {
     document.getElementById("rep-detail-img").innerHTML = `<img src="${rep.imagenUrl}" style="width:100%; height:100%; object-fit:cover;" />`;
  } else {
     document.getElementById("rep-detail-img").innerHTML = `🕊️`;
  }

  document.getElementById("rep-detail-name").textContent = rep.nombre;
  
  const spanMacho = `<span style="background:var(--macho-dim); color:var(--macho); padding:4px 8px; border-radius:4px; font-size:0.8rem; font-weight:600;">♂ Macho</span>`;
  const spanHembra = `<span style="background:var(--hembra-dim); color:var(--hembra); padding:4px 8px; border-radius:4px; font-size:0.8rem; font-weight:600;">♀ Hembra</span>`;
  document.getElementById("rep-detail-badges").innerHTML = rep.sexo === "macho" ? spanMacho : rep.sexo === "hembra" ? spanHembra : "";
  
  document.getElementById("rep-detail-notas").textContent = rep.notas || "Sin observaciones adicionales.";

  // Buscar parejas
  const parejasDelRep = cache.parejas.filter(p => p.machoId === id || p.hembraId === id);
  const parejasList = document.getElementById("rep-detail-parejas-list");
  parejasList.innerHTML = "";
  if (parejasDelRep.length === 0) {
    parejasList.innerHTML = `<p style="color:var(--text-secondary); font-size:0.9rem;">No tiene parejas registradas.</p>`;
  } else {
    parejasDelRep.forEach(p => {
      const isMacho = p.machoId === id;
      const otherId = isMacho ? p.hembraId : p.machoId;
      const otherRep = cache.reproductores.find(r => r.id === otherId);
      const otherName = otherRep?.nombre || "Desconocido";
      const icon = isMacho ? "♀️" : "♂️";
      
      const el = document.createElement("div");
      el.style = "display:flex; justify-content:space-between; align-items:center; background:var(--bg-elevated); padding:0.8rem 1rem; border-radius:var(--radius-sm); border:1px solid var(--border);";
      el.innerHTML = `
        <div>
           <div style="font-weight:600; color:var(--text-primary); margin-bottom:0.2rem;">Con ${otherName} ${icon}</div>
           <div style="font-size:0.8rem; color:var(--text-secondary);">Formada: ${formatDate(p.fechaFormacion)}</div>
        </div>
      `;
      parejasList.appendChild(el);
    });
  }

  // Buscar hijos (Pichones)
  const hijos = cache.pichones.filter(p => p.machoId === id || p.hembraId === id);
  const hijosGrid = document.getElementById("rep-detail-hijos-grid");
  hijosGrid.innerHTML = "";
  
  const machos = hijos.filter(h => h.sexo === "macho").length;
  const hembras = hijos.filter(h => h.sexo === "hembra").length;
  document.getElementById("rep-detail-stats").innerHTML = `
    <strong>${hijos.length}</strong> Total &nbsp;|&nbsp; 
    <span style="color:var(--macho)">${machos} ♂</span> &nbsp;|&nbsp; 
    <span style="color:var(--hembra)">${hembras} ♀</span>
  `;

  if (hijos.length === 0) {
    hijosGrid.innerHTML = `<p style="color:var(--text-secondary); font-size:0.9rem; grid-column: 1 / -1;">No hay descendencia registrada.</p>`;
  } else {
    // Ordenar por anilla
    hijos.sort((a,b) => (a.anilla||"").localeCompare(b.anilla||"")).forEach(h => {
      const el = document.createElement("div");
      el.style = "background:var(--bg-elevated); border:1px solid var(--border); border-radius:var(--radius-sm); padding:1rem; display:flex; flex-direction:column; gap:0.5rem;";
      
      let badge = "";
      if (h.estado && h.estado !== "en_palomar") {
         badge = `<span style="font-size:0.7rem; background:var(--danger-dim); color:var(--text-primary); padding:2px 6px; border-radius:4px; align-self:flex-start;">${h.estado.toUpperCase()}</span>`;
      }

      el.innerHTML = `
        <div style="font-weight:600; color:var(--accent);">🔖 ${h.anilla || "Sin anilla"}</div>
        <div style="font-size:0.85rem;">${sexBadge(h.sexo || "desconocido")}</div>
        ${badge}
      `;
      hijosGrid.appendChild(el);
    });
  }

  // Navegación
  document.querySelectorAll(".section").forEach(s => s.classList.add("hidden"));
  document.getElementById("section-reproductor-detalle").classList.remove("hidden");
}

document.getElementById("btn-back-reproductores")?.addEventListener("click", () => {
  document.getElementById("section-reproductor-detalle").classList.add("hidden");
  document.getElementById("section-reproductores").classList.remove("hidden");
});

// ═══════════════════════════════════════════════════
//  PAREJAS
// ═══════════════════════════════════════════════════

async function loadParejas() {
  const snap = await userPath("parejas").orderBy("fechaFormacion", "desc").get();
  cache.parejas = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  renderParejas();
}

function renderParejas() {
  const list  = document.getElementById("parejas-list");
  const empty = document.getElementById("parejas-empty");
  list.querySelectorAll(".pair-card").forEach(c => c.remove());

  if (cache.parejas.length === 0) {
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  cache.parejas.forEach(p => {
    const macho  = cache.reproductores.find(r => r.id === p.machoId);
    const hembra = cache.reproductores.find(r => r.id === p.hembraId);

    const card = document.createElement("div");
    card.className = "pair-card";
    card.innerHTML = `
      <div class="pair-birds">
        <div class="pair-bird">
          ${birdImg(macho?.imagenUrl, macho?.nombre, "avatar")}
          <span class="pair-bird-name">${macho?.nombre || "Desconocido"}</span>
          <span style="font-size:0.75rem;color:var(--macho)">♂ Macho</span>
        </div>
        <span class="pair-heart">❤️</span>
        <div class="pair-bird">
          ${birdImg(hembra?.imagenUrl, hembra?.nombre, "avatar")}
          <span class="pair-bird-name">${hembra?.nombre || "Desconocido"}</span>
          <span style="font-size:0.75rem;color:var(--hembra)">♀ Hembra</span>
        </div>
      </div>
      <div class="pair-meta">
        <span class="pair-date">📅 Formada: ${formatDate(p.fechaFormacion)}</span>
        ${p.notas ? `<span>${p.notas}</span>` : ""}
      </div>
      <div class="pair-actions">
        <button class="btn btn-icon" data-del-pareja="${p.id}" title="Eliminar pareja">🗑️</button>
      </div>`;
    list.appendChild(card);
  });

  list.querySelectorAll("[data-del-pareja]").forEach(btn =>
    btn.addEventListener("click", () => deletePareja(btn.dataset.delPareja)));
}

document.getElementById("btn-add-pareja").addEventListener("click", () => {
  const machos  = cache.reproductores.filter(r => r.sexo === "macho");
  const hembras = cache.reproductores.filter(r => r.sexo === "hembra");

  if (machos.length === 0 || hembras.length === 0) {
    toast("Necesitas al menos un macho y una hembra en reproductores.", "error");
    return;
  }

  const machoOpts  = machos.map(m  => `<option value="${m.id}">${m.nombre}</option>`).join("");
  const hembraOpts = hembras.map(h => `<option value="${h.id}">${h.nombre}</option>`).join("");

  const html = `
    <div class="field-group">
      <label>Macho ♂</label>
      <select id="pareja-macho">${machoOpts}</select>
    </div>
    <div class="field-group">
      <label>Hembra ♀</label>
      <select id="pareja-hembra">${hembraOpts}</select>
    </div>
    <div class="field-group">
      <label>Fecha de formación</label>
      <input type="date" id="pareja-fecha" value="${new Date().toISOString().split("T")[0]}" />
    </div>
    <div class="field-group">
      <label>Notas</label>
      <textarea id="pareja-notas" placeholder="Observaciones sobre la pareja…"></textarea>
    </div>
    <div class="modal-actions">
      <button class="btn btn-ghost" id="pareja-cancel">Cancelar</button>
      <button class="btn btn-primary" id="pareja-save">Crear pareja</button>
    </div>`;

  openModal("Nueva pareja", html);

  document.getElementById("pareja-cancel").addEventListener("click", closeModal);
  document.getElementById("pareja-save").addEventListener("click", savePareja);
});

async function savePareja() {
  const machoId        = document.getElementById("pareja-macho").value;
  const hembraId       = document.getElementById("pareja-hembra").value;
  const fechaFormacion = document.getElementById("pareja-fecha").value;
  const notas          = document.getElementById("pareja-notas").value.trim();

  if (machoId === hembraId) { toast("El macho y la hembra no pueden ser el mismo.", "error"); return; }

  // Comprobar si la pareja ya existe
  const dup = cache.parejas.find(p => p.machoId === machoId && p.hembraId === hembraId);
  if (dup) { toast("Esta pareja ya está registrada.", "error"); return; }

  const btn = document.getElementById("pareja-save");
  btn.disabled = true; btn.textContent = "Guardando…";

  try {
    await userPath("parejas").add({
      machoId, hembraId, fechaFormacion, notas,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    toast("Pareja creada.", "success");
    closeModal();
    await loadParejas();
  } catch (err) {
    toast("Error al crear la pareja: " + err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

async function deletePareja(id) {
  const ok = await confirmAction("¿Eliminar esta pareja? El historial de crías no se verá afectado.");
  if (!ok) return;
  try {
    await userPath("parejas").doc(id).delete();
    toast("Pareja eliminada.", "success");
    await loadParejas();
  } catch (err) {
    toast("Error al eliminar la pareja.", "error");
  }
}

// ═══════════════════════════════════════════════════
//  CRÍA
// ═══════════════════════════════════════════════════

async function loadCrias() {
  const snap = await userPath("crias").orderBy("fechaPuesta", "desc").get();
  cache.crias = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  renderCrias();
}

function renderCrias() {
  const list  = document.getElementById("cria-list");
  const empty = document.getElementById("cria-empty");
  list.querySelectorAll(".cria-card").forEach(c => c.remove());

  if (cache.crias.length === 0) {
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  cache.crias.forEach(c => {
    const macho  = cache.reproductores.find(r => r.id === c.machoId);
    const hembra = cache.reproductores.find(r => r.id === c.hembraId);
    const pichones = (c.pichones || []).map(p =>
      `<span class="chip">🐣 ${p.anilla || "Sin anilla"}</span>`).join("");

    const card = document.createElement("div");
    card.className = "cria-card";
    card.innerHTML = `
      <div class="cria-card-header">
        <div class="cria-pareja-label">
          ${macho?.nombre || "Macho"} ❤️ ${hembra?.nombre || "Hembra"}
        </div>
        <div class="cria-dates">
          <span class="cria-date-item"><span>🥚</span> Puesta: ${formatDate(c.fechaPuesta)}</span>
          ${c.fechaNacimiento ? `<span class="cria-date-item"><span>🐣</span> Nacimiento: ${formatDate(c.fechaNacimiento)}</span>` : ""}
        </div>
      </div>
      ${pichones ? `<div class="cria-pichones-label">Pichones (${(c.pichones||[]).length})</div>
      <div class="cria-pichones-chips">${pichones}</div>` : ""}
      <div class="cria-actions">
        <button class="btn btn-icon" data-edit-cria="${c.id}" title="Editar">✏️</button>
        <button class="btn btn-icon" data-del-cria="${c.id}" title="Eliminar">🗑️</button>
      </div>`;
    list.appendChild(card);
  });

  list.querySelectorAll("[data-edit-cria]").forEach(btn =>
    btn.addEventListener("click", () => openCriaModal(cache.crias.find(c => c.id === btn.dataset.editCria))));
  list.querySelectorAll("[data-del-cria]").forEach(btn =>
    btn.addEventListener("click", () => deleteCria(btn.dataset.delCria)));
}

document.getElementById("btn-add-cria").addEventListener("click", () => openCriaModal());

function openCriaModal(cria = null) {
  const isEdit = !!cria;
  const machos  = cache.reproductores.filter(r => r.sexo === "macho");
  const hembras = cache.reproductores.filter(r => r.sexo === "hembra");

  const machoOpts  = machos.map(m =>
    `<option value="${m.id}" ${isEdit && cria.machoId === m.id ? "selected" : ""}>${m.nombre}</option>`).join("");
  const hembraOpts = hembras.map(h =>
    `<option value="${h.id}" ${isEdit && cria.hembraId === h.id ? "selected" : ""}>${h.nombre}</option>`).join("");

  const existingPichones = (isEdit && cria.pichones)
    ? cria.pichones.map((p, i) => pichonFormRow(i, p)).join("")
    : pichonFormRow(0);

  const html = `
    <div class="form-row">
      <div class="field-group">
        <label>Macho ♂</label>
        <select id="cria-macho">${machoOpts || "<option value=''>Sin machos</option>"}</select>
      </div>
      <div class="field-group">
        <label>Hembra ♀</label>
        <select id="cria-hembra">${hembraOpts || "<option value=''>Sin hembras</option>"}</select>
      </div>
    </div>
    <div class="form-row">
      <div class="field-group" style="display:none;">
        <label>Fecha de puesta</label>
        <input type="date" id="cria-puesta" value="${isEdit ? cria.fechaPuesta || "" : ""}" />
      </div>
      <div class="field-group">
        <label>Fecha de nacimiento</label>
        <input type="date" id="cria-nacimiento" value="${isEdit ? cria.fechaNacimiento || "" : ""}" required />
        <span style="font-size:0.75rem; color:var(--text-secondary); margin-top:4px;">La fecha de puesta se calculará automáticamente (-19 días).</span>
      </div>
    </div>

    <div style="border-top:1px solid var(--border);padding-top:1rem;">
      <label style="font-size:0.82rem;font-weight:600;color:var(--text-secondary);text-transform:uppercase;letter-spacing:.04em;">
        Pichones de esta cría
      </label>
      <div class="pichones-form-list" id="pichones-form-list" style="margin-top:.8rem;">
        ${existingPichones}
      </div>
      <button class="btn btn-ghost" id="add-pichon-row" style="margin-top:.6rem;font-size:.84rem;">+ Añadir pichón</button>
    </div>

    <div class="modal-actions">
      <button class="btn btn-ghost" id="cria-cancel">Cancelar</button>
      <button class="btn btn-primary" id="cria-save">${isEdit ? "Guardar cambios" : "Registrar cría"}</button>
    </div>`;

  openModal(isEdit ? "Editar cría" : "Registrar nueva cría", html);

  let rowCount = isEdit ? (cria.pichones?.length || 1) : 1;

  document.getElementById("add-pichon-row").addEventListener("click", () => {
    const container = document.getElementById("pichones-form-list");
    container.insertAdjacentHTML("beforeend", pichonFormRow(rowCount++));
  });

  document.getElementById("pichones-form-list").addEventListener("click", e => {
    if (e.target.classList.contains("remove-pichon-row")) {
      const rows = document.querySelectorAll(".pichon-form-item");
      if (rows.length > 1) e.target.closest(".pichon-form-item").remove();
    }
  });

  document.getElementById("cria-nacimiento").addEventListener("change", (e) => {
    const nac = e.target.value;
    if (!nac) return;
    const d = new Date(nac);
    d.setDate(d.getDate() - 19);
    document.getElementById("cria-puesta").value = d.toISOString().split("T")[0];
  });

  document.getElementById("cria-cancel").addEventListener("click", closeModal);
  document.getElementById("cria-save").addEventListener("click", () => saveCria(isEdit ? cria.id : null));
}

function pichonFormRow(index, data = {}) {
  return `
    <div class="pichon-form-item">
      <input type="text" class="p-anilla" placeholder="Nº anilla" value="${data.anilla || ""}"
             style="background:var(--bg-elevated);border:1px solid var(--border);border-radius:var(--radius-sm);padding:.55rem .8rem;"/>
      <select class="p-sexo" style="background:var(--bg-elevated);border:1px solid var(--border);border-radius:var(--radius-sm);padding:.55rem .8rem;">
        <option value="desconocido" ${(data.sexo||"desconocido")==="desconocido"?"selected":""}>Sin determinar</option>
        <option value="macho"  ${data.sexo==="macho" ?"selected":""}>Macho</option>
        <option value="hembra" ${data.sexo==="hembra"?"selected":""}>Hembra</option>
      </select>
      <button class="btn btn-icon remove-pichon-row" title="Quitar">✕</button>
    </div>`;
}

async function saveCria(id = null) {
  const machoId        = document.getElementById("cria-macho")?.value;
  const hembraId       = document.getElementById("cria-hembra")?.value;
  const fechaPuesta    = document.getElementById("cria-puesta").value;
  const fechaNacimiento = document.getElementById("cria-nacimiento").value;

  if (!fechaNacimiento) { toast("La fecha de nacimiento es obligatoria.", "error"); return; }
  
  // Si no hay fecha de puesta (aunque debería estar calculada), calculamos de nuevo por seguridad
  let finalFechaPuesta = fechaPuesta;
  if (!finalFechaPuesta && fechaNacimiento) {
    const d = new Date(fechaNacimiento);
    d.setDate(d.getDate() - 19);
    finalFechaPuesta = d.toISOString().split("T")[0];
  }

  if (!finalFechaPuesta) { toast("No se pudo determinar la fecha de puesta.", "error"); return; }

  // Recoger pichones del formulario
  const pichones = [];
  document.querySelectorAll(".pichon-form-item").forEach(row => {
    const anilla = row.querySelector(".p-anilla")?.value.trim();
    const sexo   = row.querySelector(".p-sexo")?.value;
    if (anilla || sexo) pichones.push({ anilla: anilla || "", sexo: sexo || "desconocido" });
  });

  const btn = document.getElementById("cria-save");
  btn.disabled = true; btn.textContent = "Guardando…";

  try {
    const data = {
      machoId, hembraId, fechaPuesta: finalFechaPuesta, fechaNacimiento, pichones,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };

    if (id) {
      await userPath("crias").doc(id).update(data);
      // Sincronizar pichones también al EDITAR si tienen anilla nueva
      for (const p of pichones) {
        if (p.anilla && !cache.pichones.some(cp => cp.anilla === p.anilla)) {
          await userPath("pichones").add({
            anilla: p.anilla,
            sexo: p.sexo || "desconocido",
            machoId: machoId || null,
            hembraId: hembraId || null,
            criaId: id,
            plumaColor: "",
            estado: "en_palomar",
            notas: "",
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
          });
        }
      }
      toast("Cría actualizada.", "success");
    } else {
      data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
      const criaRef = await userPath("crias").add(data);
      // Auto-crear documentación de pichones de esta cría
      for (const p of pichones) {
        await userPath("pichones").add({
          anilla: p.anilla || "Cría sin anilla",
          sexo: p.sexo || "desconocido",
          machoId: machoId || null,
          hembraId: hembraId || null,
          criaId: criaRef.id,
          plumaColor: "",
          estado: "en_palomar",
          notas: "",
          createdAt: firebase.firestore.FieldValue.serverTimestamp(),
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
      }
      toast("Cría registrada y pichones enlazados.", "success");
    }

    closeModal();
    await loadCrias();
    await loadPichones(); // Refrescar si se añadieron pichones
  } catch (err) {
    toast("Error: " + err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

async function deleteCria(id) {
  const ok = await confirmAction("¿Eliminar este registro de cría? Los pichones asociados no se eliminarán.");
  if (!ok) return;
  try {
    await userPath("crias").doc(id).delete();
    toast("Cría eliminada.", "success");
    await loadCrias();
  } catch (err) {
    toast("Error al eliminar.", "error");
  }
}

// ═══════════════════════════════════════════════════
//  PICHONES
// ═══════════════════════════════════════════════════

async function loadPichones() {
  const snap = await userPath("pichones").orderBy("anilla").get();
  cache.pichones = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  renderPichones();
}

function renderPichones() {
  const grid  = document.getElementById("pichones-grid");
  const empty = document.getElementById("pichones-empty");
  const list  = filterSexP === "all"
    ? cache.pichones
    : cache.pichones.filter(p => p.sexo === filterSexP);

  grid.querySelectorAll(".pigeon-card").forEach(c => c.remove());

  if (list.length === 0) {
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  list.forEach(p => {
    const card = document.createElement("div");
    card.className = "pigeon-card";
    card.innerHTML = `
      ${birdImg(p.imagenUrl, p.anilla)}
      <div class="card-body">
        <div class="card-name" title="Anilla: ${p.anilla}">🔖 ${p.anilla || "Sin anilla"}</div>
        ${sexBadge(p.sexo || "desconocido")}
        ${p.estado && p.estado !== "en_palomar" ? `<span style="display:inline-block; font-size:0.75rem; background:var(--danger-dim); color:var(--text-primary); padding:2px 6px; border-radius:4px; margin-left:4px; margin-bottom: 0.6rem;">${p.estado.toUpperCase()}</span>` : ""}
        ${p.plumaColor ? `<div style="font-size:0.8rem; color:var(--accent); margin-bottom:0.4rem; font-weight: 500;">🪶 ${p.plumaColor}</div>` : ""}
        ${p.notas ? `<div class="card-notes">${p.notas}</div>` : ""}
        <div class="card-actions">
          <button class="btn btn-icon" data-edit-pichon="${p.id}" title="Editar">✏️</button>
          <button class="btn btn-icon" data-del-pichon="${p.id}" title="Eliminar">🗑️</button>
        </div>
      </div>`;
    grid.appendChild(card);
  });

  grid.querySelectorAll("[data-edit-pichon]").forEach(btn =>
    btn.addEventListener("click", () => openPichonModal(cache.pichones.find(p => p.id === btn.dataset.editPichon))));
  grid.querySelectorAll("[data-del-pichon]").forEach(btn =>
    btn.addEventListener("click", () => deletePichon(btn.dataset.delPichon)));
}

// ─── Filtros pichones ─────────────────────────────────
document.querySelectorAll(".filter-btn-p").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".filter-btn-p").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    filterSexP = btn.dataset.filterP;
    renderPichones();
  });
});

document.getElementById("btn-add-pichon").addEventListener("click", () => openPichonModal());

function openPichonModal(pichon = null) {
  const isEdit = !!pichon;
  const html = `
    <div class="field-group">
      <label>Número de anilla</label>
      <input type="text" id="pich-anilla" value="${isEdit ? pichon.anilla || "" : ""}" placeholder="Ej: ES2024-001" />
    </div>
    <div class="field-group">
      <label>Sexo</label>
      <select id="pich-sexo">
        <option value="desconocido" ${!isEdit || pichon.sexo==="desconocido" ? "selected":""}>Sin determinar</option>
        <option value="macho"  ${isEdit && pichon.sexo==="macho"  ?"selected":""}>Macho</option>
        <option value="hembra" ${isEdit && pichon.sexo==="hembra" ?"selected":""}>Hembra</option>
      </select>
    </div>
    <div class="field-group">
      <label>Pluma de color</label>
      <input type="text" id="pich-pluma" value="${isEdit ? pichon.plumaColor || "" : ""}" placeholder="Ej: Azul, Azul Ahumado, Rodado" />
    </div>
    <div class="field-group">
      <label>Estado</label>
      <select id="pich-estado">
        <option value="en_palomar" ${!isEdit || pichon.estado==="en_palomar" ? "selected":""}>En palomar</option>
        <option value="regalado"   ${isEdit && pichon.estado==="regalado"   ?"selected":""}>Regalado</option>
        <option value="vendido"    ${isEdit && pichon.estado==="vendido"    ?"selected":""}>Vendido</option>
        <option value="perdido"    ${isEdit && pichon.estado==="perdido"    ?"selected":""}>Perdido / Baja</option>
      </select>
    </div>
    <div class="field-group">
      <label>Imagen</label>
      <div class="img-upload-area" id="pich-upload-area">
        <input type="file" id="pich-imagen" accept="image/*" />
        <div class="img-upload-label">
          ${isEdit && pichon.imagenUrl
            ? `<img src="${pichon.imagenUrl}" class="img-preview" alt="preview"/>`
            : "📷 Clic para seleccionar imagen"}
        </div>
      </div>
    </div>
    <div class="field-group">
      <label>Notas de entrenamiento</label>
      <textarea id="pich-notas" placeholder="Historial de vuelos, entrenamiento, observaciones…">${isEdit ? pichon.notas || "" : ""}</textarea>
    </div>
    <div class="modal-actions">
      <button class="btn btn-ghost" id="pich-cancel">Cancelar</button>
      <button class="btn btn-primary" id="pich-save">${isEdit ? "Guardar cambios" : "Añadir pichón"}</button>
    </div>`;

  openModal(isEdit ? "Editar pichón" : "Nuevo pichón", html);

  document.getElementById("pich-imagen").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const b64 = await fileToBase64(file);
    document.querySelector("#pich-upload-area .img-upload-label").innerHTML =
      `<img src="${b64}" class="img-preview" />`;
  });

  document.getElementById("pich-cancel").addEventListener("click", closeModal);
  document.getElementById("pich-save").addEventListener("click", () =>
    savePichon(isEdit ? pichon.id : null));
}

async function savePichon(id = null) {
  const anilla     = document.getElementById("pich-anilla").value.trim();
  const sexo       = document.getElementById("pich-sexo").value;
  const plumaColor = document.getElementById("pich-pluma").value.trim();
  const estado     = document.getElementById("pich-estado").value;
  const notas      = document.getElementById("pich-notas").value.trim();
  const file       = document.getElementById("pich-imagen").files[0];

  const btn = document.getElementById("pich-save");
  btn.disabled = true; btn.textContent = "Guardando…";

  try {
    let imagenUrl = null;
    if (file) imagenUrl = await uploadImage(file, "pichones", id || db.collection("x").doc().id);

    const data = { anilla, sexo, plumaColor, estado, notas, updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
    if (imagenUrl) data.imagenUrl = imagenUrl;

    if (id) {
      await userPath("pichones").doc(id).update(data);
      toast("Pichón actualizado.", "success");
    } else {
      data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
      await userPath("pichones").add(data);
      toast("Pichón añadido.", "success");
    }

    closeModal();
    await loadPichones();
    updateStats();
  } catch (err) {
    toast("Error: " + err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

async function deletePichon(id) {
  const pichon = cache.pichones.find(p => p.id === id);
  const ok = await confirmAction(`¿Eliminar el pichón "${pichon?.anilla || "sin anilla"}"?`);
  if (!ok) return;
  try {
    await userPath("pichones").doc(id).delete();
    if (pichon?.imagenUrl) {
      try { await storage.refFromURL(pichon.imagenUrl).delete(); } catch (_) {}
    }
    toast("Pichón eliminado.", "success");
    await loadPichones();
    updateStats();
  } catch (err) {
    toast("Error al eliminar.", "error");
  }
}

// ═══════════════════════════════════════════════════
//  ESTADÍSTICAS + GRÁFICOS
// ═══════════════════════════════════════════════════

function updateStats() {
  const total   = cache.pichones.length;
  const machos  = cache.pichones.filter(p => p.sexo === "macho").length;
  const hembras = cache.pichones.filter(p => p.sexo === "hembra").length;
  const pctM    = total > 0 ? Math.round((machos  / total) * 100) : 0;
  const pctH    = total > 0 ? Math.round((hembras / total) * 100) : 0;

  const parejas = cache.parejas.length;
  const reps    = cache.reproductores.length;

  document.getElementById("stat-reproductores").textContent = reps;
  document.getElementById("stat-parejas").textContent       = parejas;
  document.getElementById("stat-pichones").textContent      = total;
  document.getElementById("stat-machos-pct").textContent    = pctM + "%";
  document.getElementById("stat-hembras-pct").textContent   = pctH + "%";

  renderChartSexo(machos, hembras, total - machos - hembras);
  renderChartMeses();
  renderAdvancedStats();
}

function renderAdvancedStats() {
  const tableBody = document.getElementById("stat-reproductores-table");
  const bestPairDiv = document.getElementById("stat-best-pair");
  if (!tableBody || !bestPairDiv) return;

  const pairStats = {};
  const repStats = {};

  cache.reproductores.forEach(r => {
    repStats[r.id] = { nombre: r.nombre, total: 0, machos: 0, hembras: 0 };
  });

  cache.pichones.forEach(p => {
    if (!p.machoId && !p.hembraId) return;
    
    [p.machoId, p.hembraId].forEach(parentId => {
      if (parentId && repStats[parentId]) {
        repStats[parentId].total++;
        if (p.sexo === "macho") repStats[parentId].machos++;
        if (p.sexo === "hembra") repStats[parentId].hembras++;
      }
    });

    if (p.machoId && p.hembraId) {
      const pairKey = p.machoId + "_" + p.hembraId;
      if (!pairStats[pairKey]) {
        pairStats[pairKey] = {
           machoNombre: repStats[p.machoId]?.nombre || "Desconocido",
           hembraNombre: repStats[p.hembraId]?.nombre || "Desconocido",
           total: 0, machos: 0, hembras: 0
        };
      }
      pairStats[pairKey].total++;
      if (p.sexo === "macho") pairStats[pairKey].machos++;
      if (p.sexo === "hembra") pairStats[pairKey].hembras++;
    }
  });

  let topMachoPair = null;
  let topMachoPct = -1;

  tableBody.innerHTML = "";
  
  Object.values(pairStats).sort((a,b)=>b.total-a.total).forEach(pair => {
      const pctM = pair.total > 0 ? Math.round((pair.machos / pair.total) * 100) : 0;
      const pctH = pair.total > 0 ? Math.round((pair.hembras / pair.total) * 100) : 0;
      
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td style="padding:0.8rem 0.6rem;border-bottom:1px solid var(--border);">
          <strong>${pair.machoNombre}</strong> ❤️ <strong>${pair.hembraNombre}</strong>
        </td>
        <td style="padding:0.8rem 0.6rem;border-bottom:1px solid var(--border);">${pair.total}</td>
        <td style="padding:0.8rem 0.6rem;border-bottom:1px solid var(--border);color:var(--macho);">${pair.machos} (${pctM}%)</td>
        <td style="padding:0.8rem 0.6rem;border-bottom:1px solid var(--border);color:var(--hembra);">${pair.hembras} (${pctH}%)</td>
      `;
      tableBody.appendChild(tr);

      // Usar a partir de x crías como umbral de confianza. Aquí usamos 1 si no hay mas, pero dándole prioridad al que más saca.
      if (pair.total > 0 && pctM > topMachoPct) {
         topMachoPct = pctM;
         topMachoPair = pair;
      } else if (pair.total > 0 && pctM === topMachoPct && topMachoPair && pair.total > topMachoPair.total) {
         topMachoPair = pair;
      }
  });

  if (topMachoPair) {
    bestPairDiv.innerHTML = `<span style="font-size:1.4rem;">💡</span> Para maximizar el porcentaje de machos (${topMachoPct}%), te recomendamos re-emparejar a <strong>${topMachoPair.machoNombre}</strong> con <strong>${topMachoPair.hembraNombre}</strong>. Produjeron ${topMachoPair.machos} machos de ${topMachoPair.total} crías.`;
  } else {
    bestPairDiv.innerHTML = "No hay datos de crías suficientes para generar una recomendación confiable.";
  }
}

function renderChartSexo(machos, hembras, desconocidos) {
  const ctx = document.getElementById("chart-sexo");
  if (!ctx) return;
  if (chartSexo) chartSexo.destroy();

  chartSexo = new Chart(ctx, {
    type: "doughnut",
    data: {
      labels: ["Machos", "Hembras", "Sin determinar"],
      datasets: [{
        data: [machos, hembras, desconocidos],
        backgroundColor: ["rgba(110,168,222,0.8)", "rgba(224,127,160,0.8)", "rgba(138,138,154,0.5)"],
        borderColor:     ["#6ea8de", "#e07fa0", "#8a8a9a"],
        borderWidth: 2,
        hoverOffset: 8
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom", labels: { color: "#9a9590", font: { family: "Helvetica Neue, Helvetica, Arial, sans-serif" }, padding: 14 } },
        tooltip: { callbacks: {
          label: ctx => ` ${ctx.label}: ${ctx.parsed} (${((ctx.parsed / (machos+hembras+desconocidos||1))*100).toFixed(0)}%)`
        }}
      },
      cutout: "65%"
    }
  });
}

function renderChartMeses() {
  const ctx = document.getElementById("chart-meses");
  if (!ctx) return;
  if (chartMeses) chartMeses.destroy();

  // Contar pichones por mes de nacimiento (de las crías)
  const meses = Array(12).fill(0);
  cache.crias.forEach(c => {
    if (c.fechaNacimiento) {
      const m = new Date(c.fechaNacimiento).getMonth();
      meses[m] += (c.pichones?.length || 0);
    }
  });

  const labels = ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"];

  chartMeses = new Chart(ctx, {
    type: "bar",
    data: {
      labels,
      datasets: [{
        label: "Pichones nacidos",
        data: meses,
        backgroundColor: "rgba(201,169,110,0.6)",
        borderColor: "#c9a96e",
        borderWidth: 2,
        borderRadius: 6
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: {
          ticks: { color: "#9a9590", font: { family: "Helvetica Neue, Helvetica, Arial, sans-serif" } },
          grid: { color: "rgba(255,255,255,0.04)" }
        },
        y: {
          ticks: { color: "#9a9590", stepSize: 1, font: { family: "Helvetica Neue, Helvetica, Arial, sans-serif" } },
          grid: { color: "rgba(255,255,255,0.06)" },
          beginAtZero: true
        }
      }
    }
  });
}

// ═══════════════════════════════════════════════════
//  APARATOS
// ═══════════════════════════════════════════════════

async function loadAparatos() {
  const snap = await userPath("aparatos").orderBy("numero").get();
  cache.aparatos = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  renderAparatos();
}

function renderAparatos() {
  const list  = document.getElementById("aparatos-list");
  const empty = document.getElementById("aparatos-empty");
  list.querySelectorAll(".pair-card").forEach(c => c.remove());

  if (cache.aparatos.length === 0) {
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  cache.aparatos.forEach(a => {
    const card = document.createElement("div");
    card.className = "pair-card"; 
    card.innerHTML = `
      <div class="pair-birds">
        <div class="pair-bird" style="flex-direction:row; gap:1rem;">
          <div class="pair-bird-img" style="font-size:2rem;width:40px;height:40px;background:transparent;">📡</div>
          <div style="text-align:left;">
            <div class="pair-bird-name" style="font-size:1.1rem; color:var(--accent);">Nº ${a.numero}</div>
            <div style="font-size:0.9rem;">Palomo: <strong>${a.palomoNombre || "Sin asignar"}</strong></div>
          </div>
        </div>
      </div>
      <div class="pair-meta">
        ${a.notas ? `<span>${a.notas}</span>` : ""}
      </div>
      <div class="pair-actions">
        <button class="btn btn-icon" data-edit-aparato="${a.id}" title="Editar">✏️</button>
        <button class="btn btn-icon" data-del-aparato="${a.id}" title="Eliminar">🗑️</button>
      </div>`;
    list.appendChild(card);
  });

  list.querySelectorAll("[data-edit-aparato]").forEach(btn =>
    btn.addEventListener("click", () => openAparatoModal(cache.aparatos.find(x => x.id === btn.dataset.editAparato))));
  list.querySelectorAll("[data-del-aparato]").forEach(btn =>
    btn.addEventListener("click", () => deleteAparato(btn.dataset.delAparato)));
}

document.getElementById("btn-add-aparato").addEventListener("click", () => openAparatoModal());

function openAparatoModal(aparato = null) {
  const isEdit = !!aparato;

  const repOpts = cache.reproductores.map(r => `<option value="${r.nombre}" ${isEdit && aparato.palomoNombre===r.nombre?"selected":""}>${r.nombre}</option>`).join("");
  const pichOpts = cache.pichones.map(p => {
    const n = p.anilla || "Pichón sin anilla";
    return `<option value="${n}" ${isEdit && aparato.palomoNombre===n?"selected":""}>${n}</option>`;
  }).join("");

  const html = `
    <div class="field-group">
      <label>Número/ID del Transmisor</label>
      <input type="text" id="apa-numero" value="${isEdit ? aparato.numero || "" : ""}" placeholder="Ej: TX-1234" required />
    </div>
    <div class="field-group">
      <label>Nombre del Palomo</label>
      <input type="text" id="apa-palomo" list="apa-palomos-list" value="${isEdit ? aparato.palomoNombre || "" : ""}" placeholder="Ej: Azul 001" />
      <datalist id="apa-palomos-list">
        ${repOpts}
        ${pichOpts}
      </datalist>
      <span style="font-size:0.8rem;color:var(--text-secondary);margin-top:2px;">Escribe el nombre o selecciona uno de la lista.</span>
    </div>
    <div class="field-group">
      <label>Notas</label>
      <textarea id="apa-notas" placeholder="Estado de batería, observaciones…">${isEdit ? aparato.notas || "" : ""}</textarea>
    </div>
    <div class="modal-actions">
      <button class="btn btn-ghost" id="apa-cancel">Cancelar</button>
      <button class="btn btn-primary" id="apa-save">${isEdit ? "Guardar cambios" : "Añadir aparato"}</button>
    </div>`;

  openModal(isEdit ? "Editar Aparato" : "Añadir Nuevo Aparato", html);

  document.getElementById("apa-cancel").addEventListener("click", closeModal);
  document.getElementById("apa-save").addEventListener("click", () => saveAparato(isEdit ? aparato.id : null));
}

async function saveAparato(id = null) {
  const numero = document.getElementById("apa-numero").value.trim();
  const palomoNombre = document.getElementById("apa-palomo").value.trim();
  const notas = document.getElementById("apa-notas").value.trim();

  if (!numero) { toast("El número del aparato es obligatorio.", "error"); return; }

  const btn = document.getElementById("apa-save");
  btn.disabled = true; btn.textContent = "Guardando…";

  try {
    const data = { numero, palomoNombre, notas, updatedAt: firebase.firestore.FieldValue.serverTimestamp() };

    if (id) {
      await userPath("aparatos").doc(id).update(data);
      toast("Aparato actualizado.", "success");
    } else {
      data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
      await userPath("aparatos").add(data);
      toast("Aparato añadido.", "success");
    }

    closeModal();
    await loadAparatos();
  } catch (err) {
    toast("Error: " + err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

async function deleteAparato(id) {
  const aparato = cache.aparatos.find(a => a.id === id);
  const ok = await confirmAction(`¿Eliminar el aparato "${aparato?.numero}"?`);
  if (!ok) return;
  try {
    await userPath("aparatos").doc(id).delete();
    toast("Aparato eliminado.", "success");
    await loadAparatos();
  } catch (err) {
    toast("Error al eliminar.", "error");
  }
}

// ═══════════════════════════════════════════════════
//  ENFERMEDADES
// ═══════════════════════════════════════════════════

const enfermedadesInfo = {
  tricomoniasis: {
    icon: "🛑",
    name: "Tricomoniasis (Cáncer)",
    shortDesc: "Enfermedad producida por un protozoo. Se contagia mediante el agua de bebida y a través del embuche a los pichones.",
    desc: "La tricomoniasis, comúnmente conocida en el mundo de las palomas como 'cáncer' o 'bolitas', es una de las enfermedades más comunes y extendidas en los palomares. Está producida por un protozoo flagelado llamado Trichomonas gallinae. Afecta principalmente el tracto digestivo superior.",
    symptoms: [
      "Aparición de placas o nódulos caseosos (de color amarillento) en la boca, garganta y buche.",
      "Dificultad evidente para tragar (movimientos raros con el cuello) y pérdida de apetito.",
      "Aumento exagerado en el consumo de agua (el buche se nota lleno de agua).",
      "Pérdida de peso progresiva, abatimiento y plumaje erizado.",
      "En pichones severamente afectados, infección del cordón umbilical."
    ],
    causes: "El principal vector de contagio es el bebedero compartido, ya que el parásito sobrevive en el agua. Además, los padres portadores infectan directamente a los pichones a través de la 'leche de buche', provocando a menudo la muerte temprana en el nido.",
    treatment: "Se utilizan principios activos imidazólicos como Ronidazol, Carnidazol o Metronidazol. La prevención pasa por mantener una acidez controlada en el agua (vinagre de manzana o ácidos orgánicos para bajar el pH) y la higiene exhaustiva de bebederos. También se recomienda tratar a los reproductores antes de la cría."
  },
  coccidiosis: {
    icon: "🦠",
    name: "Coccidiosis",
    shortDesc: "Afecta al tracto intestinal y ocurre por la ingestión de ooquistes en el suelo o comederos sucios.",
    desc: "Es una infección del tracto intestinal provocada por parásitos protozoarios microscópicos conocidos como Coccidios. Estos invaden y destruyen las células del intestino, reduciendo drásticamente la absorción de los nutrientes.",
    symptoms: [
      "Diarrea acuosa persistente (mucha agua con algo de heces), a veces con tintes sanguinolentos en casos extremos.",
      "Delgadez manifiesta ('quilla' afilada) pese a que el palomo sigue comiendo.",
      "Apatía profunda, falta total de ganas de volar y plumas erizadas.",
      "Sensación constante de sed."
    ],
    causes: "Se transmite de forma feco-oral. Las palomas ingieren directamente los ooquistes maduros presentes en el suelo sucio, los posaderos, o al comer granos caídos al suelo contaminado con heces.",
    treatment: "El tratamiento más efectivo suele ser a base de Sulfamidas, Amprolio o Toltrazurilo. Para prevenirla definitivamente es imprescindible mantener los palomares muy secos (la humedad favorece al parásito), usar rejillas en el suelo para evitar el contacto con las heces y realizar desinfecciones regulares."
  },
  paramixovirosis: {
    icon: "🌀",
    name: "Paramixovirosis (Newcastle)",
    shortDesc: "Enfermedad vírica muy contagiosa. Su prevención principal es mediante la vacunación anual obligatoria.",
    desc: "La Paramixovirosis es una infección viral aguda y altamente letal en palomas. Es producida por el Paramyxovirus tipo 1 (PMV-1) y ataca simultáneamente los riñones y el sistema nervioso central.",
    symptoms: [
      "Trastornos neurológicos muy evidentes: tortícolis (el palomo gira la cabeza boca arriba), caminar en círculos, o vuelo hacia atrás.",
      "Poliuria marcada: exceso de agua en la deposición formando 'charcos' alrededor de una hez sólida verde.",
      "Temblores de cabeza, pérdida de equilibrio o parálisis total en patas y alas.",
      "Ceguera parcial o incapacidad para picar el grano del comedero."
    ],
    causes: "El contagio es aerógeno y por contacto directo con el virus presente en las secreciones nasales, heces y aerosoles respiratorios de aves enfermas. Las cestas de transporte de los clubes son un foco enorme de infección.",
    treatment: "No existe cura al tratarse de un virus. Los palomos gravemente afectados rara vez recuperan sus capacidades y se aconseja su sacrificio para evitar epidemias. La única medida eficaz es la PREVENCIÓN EXTREMA mediante inyección obligatoria de la vacuna anual."
  },
  viruela: {
    icon: "🦟",
    name: "Viruela (Poxvirus)",
    shortDesc: "Se transmite principalmente por picaduras de mosquitos. Genera nódulos en zonas sin plumas.",
    desc: "La viruela es una enfermedad infecciosa vírica, de curso más bien lento, que se da sobre todo a finales del verano y durante el otoño, asociada a épocas o zonas con poblaciones altas de insectos.",
    symptoms: [
      "Forma Cutánea (Común): Aparición de verrugas o nódulos encostrados en partes libres de plumas (alrededor de los ojos, en las narinas, comisuras del pico, y en las patas).",
      "Forma Diftérica (Húmeda): Desarrollo de placas y pseudomembranas amarillentas en la mucosa de la lengua, paladar o laringe, similares a las de las tricomonas.",
      "Lentitud, fatiga y complicaciones secundarias por rascado."
    ],
    causes: "La infección suele producirse casi siempre por la picadura de un mosquito o insecto infectado en zonas sin pluma, y puede penetrar también a través de pequeñas heridas o inhalando polvillo del palomar con costras víricas secas.",
    treatment: "El virus debe seguir su curso, no existe fármaco específico. Se busca evitar infecciones bacterianas apoyando al palomo. NO se deben arrancar las costras formadas. La vacuna de la viruela administrada a tiempo elimina la enfermedad por completo."
  },
  salmonelosis: {
    icon: "🧪",
    name: "Salmonelosis (Paratifosis)",
    shortDesc: "Bacteriana. Un brote requiere tratamiento con antibiótico específico y desinfección profunda del palomar.",
    desc: "La Salmonelosis o Paratifosis es provocada por la bacteria Salmonella typhimurium var. copenhagen. Es una de las peores pesadillas del criador dada su alta morbilidad, su carácter de brote repentino y su difícil erradicación.",
    symptoms: [
      "Inflamación articular caliente y muy dolorosa que provoca que dejen caer un ala ('ala caída') o tengan una fuerte cojera de aparición brusca.",
      "Deposiciones muy líquidas de aspecto mucoso, verdoso y con un olor sumamente fétido.",
      "Huevos hueros, problemas de infertilidad y mortalidad repentina de pichones jóvenes dentro del propio nido.",
      "Rapidísima pérdida de peso y muerte en pocos días de las aves desnutridas."
    ],
    causes: "Transmisión horizontal a través de comederos contaminados por ratones o palomas enfermas, pero también tiene transmisión vertical (de madre a hijo) ya que la bacteria anida en el ovario y el huevo nace ya infectado.",
    treatment: "Requiere un largo y constante periodo de antibióticos (Enrofloxacina, Baytril, Amoxicilina) por 10-14 días, siempre bajo test veterinario para evitar curas en falso. Tras esto, hay que restablecer la flora con probióticos y erradicar y aislar cualquier ratón del palomar."
  },
  coriza: {
    icon: "🤧",
    name: "Coriza / Complejo Respiratorio",
    shortDesc: "Infección respiratoria que se agrava drásticamente en palomares cerrados o mal ventilados.",
    desc: "Más que un patógeno único, se le llama complejo respiratorio e involucra frecuentemente a Clamidias (Ornitosis), Micoplasmas y virus herpes. Es el equivalente a un resfriado severo permanente de la paloma.",
    symptoms: [
      "Estornudos o toses constantes, especialmente audibles por la noche (ronquidos rítmicos).",
      "Narinas oscurecidas en vez del clásico blanco-talco, por la secreción de mocos y suciedad adherida.",
      "Ojos llorosos o enrojecidos (el síndrome de 'El Ojo Único').",
      "Paladar de un color gris o plomizo y desaparición de las ranuras palatinas.",
      "Desgana abismal a volar; las palomas aterrizan rápidamente exhaustas o boqueando."
    ],
    causes: "El estado inmune de la paloma baja estrepitosamente en palomares masificados, oscuros, con altas concentraciones de humedad, y especialmente cargados con polvo de excrementos secos donde los micoplasmas proliferan. El frío y el viento directo empeoran el cuadro drásticamente.",
    treatment: "Uso de antibióticos macrólidos o tetraciclinas (como Doxiciclina o Tilosina) durante un largo período, pero NINGÚN antibiótico funcionará a largo plazo si no mejora la arquitectura del palomar: hay que proporcionar aire fresco abundante SIN corrientes directas."
  }
};

function renderEnfermedades() {
  const grid = document.getElementById('disease-grid');
  if(!grid) return;
  grid.innerHTML = '';

  Object.entries(enfermedadesInfo).forEach(([id, data]) => {
    const card = document.createElement('div');
    card.className = 'disease-card disease-card-click';
    card.dataset.disease = id;
    card.style = "background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius); padding:1.4rem; transition: transform var(--transition), border-color var(--transition); cursor:pointer;";
    card.onmouseover = () => { card.style.borderColor = 'var(--border-hover)'; card.style.transform = 'translateY(-2px)'; };
    card.onmouseout = () => { card.style.borderColor = 'var(--border)'; card.style.transform = 'translateY(0)'; };

    card.innerHTML = `
      <h3 style="color:var(--danger); margin-bottom:0.6rem; font-size:1.1rem; display:flex; align-items:center; gap:0.4rem;">${data.icon} ${data.name}</h3>
      <p style="font-size:0.9rem; color:var(--text-secondary); margin-bottom:0.8rem; line-height:1.5;">${data.shortDesc}</p>
      <div style="margin-top:auto; font-size:0.85rem; color:var(--accent); font-weight:600; text-align:right;">Ver detalles →</div>
    `;
    grid.appendChild(card);
  });

  // Listeners para abrir detalles
  document.querySelectorAll('.disease-card-click').forEach(card => {
    card.addEventListener('click', () => openDiseaseDetail(card.dataset.disease));
  });
}

function openDiseaseDetail(id) {
  const data = enfermedadesInfo[id];
  if(!data) return;

  document.getElementById('dd-title').innerHTML = `<span>${data.icon}</span> ${data.name}`;
  document.getElementById('dd-desc').textContent = data.desc;
  
  const symUl = document.getElementById('dd-symptoms');
  symUl.innerHTML = '';
  data.symptoms.forEach(s => {
    const li = document.createElement('li');
    li.textContent = s;
    symUl.appendChild(li);
  });

  document.getElementById('dd-causes').textContent = data.causes;
  document.getElementById('dd-treatment').textContent = data.treatment;

  // Ocultar todas las secciones y abrir detalle
  document.querySelectorAll('.section').forEach(s => s.classList.add('hidden'));
  document.getElementById('section-enfermedad-detalle').classList.remove('hidden');
}

// Botón de volver
const btnBackEnfermedades = document.getElementById('btn-back-enfermedades');
if(btnBackEnfermedades) {
  btnBackEnfermedades.addEventListener('click', () => {
    document.getElementById('section-enfermedad-detalle').classList.add('hidden');
    document.getElementById('section-enfermedades').classList.remove('hidden');
  });
}

// Inicializar la grilla de enfermedades
renderEnfermedades();


// ═══════════════════════════════════════════════════
//  INICIALIZACIÓN — mostrar loader hasta que Firebase
//  responda con onAuthStateChanged
// ═══════════════════════════════════════════════════
// El loader se oculta dentro de onAuthStateChanged
// para garantizar que el estado de sesión esté listo.
