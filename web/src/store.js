// Autor: Mateusz Bartoszewicz
// Stan tablicy w pamięci strony i reguły, które odzwierciedlają te z bota (bot i tak sprawdza wszystko jeszcze raz).
const FILTER_KEY = 'gb_filter';
export const FILTERS = [
  ['all', 'Wszystkie'],
  ['mine', 'Moje'],
  ['urgent', 'Pilne'],
  ['free', 'Bez osoby'],
];

const SORT_KEY = 'gb_sort';
export const SORTS = [
  ['due', 'Termin oddania'],
  ['pub', 'Termin publikacji'],
  ['person', 'Osoba'],
  ['title', 'Tytuł'],
];

function loadSort() {
  try {
    const v = window.localStorage.getItem(SORT_KEY);
    return SORTS.some(([k]) => k === v) ? v : 'due';
  } catch { return 'due'; }
}

// Szukanie bez względu na wielkość liter i polskie znaki.
const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').trim();

function loadFilter() {
  try {
    const v = window.localStorage.getItem(FILTER_KEY);
    return FILTERS.some(([k]) => k === v) ? v : 'all';
  } catch { return 'all'; }
}

export function createStore() {
  const subs = new Set();
  const state = {
    me: null, // {id, name, canManage}
    statuses: [],
    restricted: new Set(),
    writingDone: new Set(), // statusy, od których termin przestaje się liczyć (tekst oddany)
    tasks: [],
    today: '',
    publishedTotal: 0,
    note: '',
    people: new Map(), // id -> {id, name, avatar}
    filter: loadFilter(),
    sort: loadSort(),
    person: '', // numer osoby z listy albo pusty (wszyscy)
    query: '', // szukany fragment tytułu
    tab: null, // aktywna zakładka w wąskim układzie
    online: true,
    activity: false,
  };

  const store = {
    state,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    emit() { for (const fn of subs) fn(state); },
    task: (id) => state.tasks.find((t) => t.id === id) || null,
    setFilter(f) {
      state.filter = f;
      try { window.localStorage.setItem(FILTER_KEY, f); } catch { /* pamięć przeglądarki bywa zablokowana, filtr działa dalej */ }
      store.emit();
    },
    setSort(v) {
      state.sort = v;
      try { window.localStorage.setItem(SORT_KEY, v); } catch { /* jak wyżej */ }
      store.emit();
    },
    setPerson(id) { state.person = id; store.emit(); },
    setQuery(q) { state.query = q; store.emit(); },
    filterActive: () => state.filter !== 'all' || Boolean(state.person) || Boolean(plain(state.query)),
    // Karty jednej kolumny w wybranej kolejności. Serwer podaje je według terminu oddania (Opublikowane: od najpóźniejszego),
    // a sortowanie jest stabilne, więc przy równych wartościach ta kolejność zostaje.
    sorted(list, status) {
      if (state.sort === 'title') return [...list].sort((a, b) => a.name.localeCompare(b.name, 'pl', { numeric: true }));
      if (state.sort === 'person') {
        const name = (t) => (state.people.get(t.assigneeId) || {}).name || '';
        return [...list].sort((a, b) => Number(!a.assigneeId) - Number(!b.assigneeId) || name(a).localeCompare(name(b), 'pl'));
      }
      if (state.sort === 'pub' && status === 'Opublikowane') {
        const day = (t) => t.pubDue || t.due || '';
        return [...list].sort((a, b) => (day(a) < day(b) ? 1 : day(a) > day(b) ? -1 : 0));
      }
      if (state.sort === 'pub') {
        const key = (t) => `${t.urgent ? 0 : 1}${t.pubDue || '9999'}`;
        return [...list].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
      }
      return list;
    },
    // Wynik /api/board. Zwraca numery osób przypisanych do zadań, których nie znamy z listy osób.
    applyBoard(data) {
      state.me = data.me;
      state.statuses = data.statuses;
      state.restricted = new Set(data.restricted);
      state.writingDone = new Set(data.writingDone || []);
      state.tasks = data.tasks;
      state.today = data.today;
      state.publishedTotal = data.publishedTotal || 0;
      state.note = data.note || '';
      if (!state.tab || !state.statuses.includes(state.tab)) state.tab = state.statuses[0];
      store.emit();
    },
    applyPeople(list) {
      state.people = new Map(list.map((p) => [p.id, p]));
      store.emit();
    },
    unknownAssignees() {
      return [...new Set(state.tasks.map((t) => t.assigneeId).filter((id) => id && !state.people.has(id)))];
    },
    replaceTask(task) {
      const i = state.tasks.findIndex((t) => t.id === task.id);
      if (i >= 0) state.tasks[i] = task;
      else state.tasks.push(task);
      store.emit();
    },
    removeTask(id) {
      state.tasks = state.tasks.filter((t) => t.id !== id);
      store.emit();
    },
    setOnline(v) {
      if (state.online !== v) { state.online = v; store.emit(); }
    },
    visible(task) {
      if (state.person && task.assigneeId !== state.person) return false;
      const q = plain(state.query);
      if (q && !plain(task.name).includes(q)) return false;
      switch (state.filter) {
        case 'mine': return Boolean(state.me) && task.assigneeId === state.me.id;
        case 'urgent': return task.urgent;
        case 'free': return !task.assigneeId;
        default: return true;
      }
    },
    // Statusy „Do publikacji” i „Opublikowane” (także wyjście z nich) zmienia tylko kierownictwo lub moderacja.
    canMove(task, to) {
      if (!state.me) return false;
      if (state.me.canManage) return true;
      return !state.restricted.has(task.status) && !state.restricted.has(to);
    },
    canDrag(task) {
      return Boolean(state.me) && (state.me.canManage || !state.restricted.has(task.status));
    },
  };
  return store;
}
