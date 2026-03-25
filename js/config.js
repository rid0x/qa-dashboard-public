export const cfg = {
  tw_key: '', tw_domain: '',
  tw_bot_key: '',
  qase_key: '', anthropic_key: '',
  lang: 'PL', env: 'STAGE',
  github_token: '',
  github_repo: '',
  github_file: 'mappings.json',
  tests_path: '',
};

export const state = {
  currentView: 'projects',
  projects: [],
  currentProject: null,
  tasklists: [],
  currentTask: null,
  qaseProjects: [],
  mappings: {},
  bugs: [],
  modalScreenshots: [],
  sessionTCScreenshots: [],
  generatedReport: '',
  generatedSummary: '',
  currentSessionTCs: null,
  testRunHistory: [],
  modalEnv: new Set(['STAGE']),
  modalLang: new Set(['PL']),
  modalDesktop: new Set(['Chrome 145']),
  modalMobile: new Set(['Chrome 145']),
  modalSeverity: new Set(['3']),
  twPersonId: null,
  monitoringData: {},
  monitoringCurrentProject: null,
  envLinks: {},
};

export const SYSTEM_PROMPT = `Jesteś QA Engineer. Piszesz raporty błędów w konkretnym stylu i szablonie.
Zasady:
- Pisz konkretnie, bez zbędnego lania wody.
- Nie stosuj pogrubień w tekście — pogrubione mają zostać tylko nagłówki (w formacie **Nagłówek:**).
- Trzymaj się struktury szablonu, nie dodawaj swoich sekcji.
- Sekcję Przeglądarki wypełnij TYLKO tymi liniami które zostały podane w danych wejściowych. Nie dodawaj linii których nie ma w danych wejściowych.
- Oczekiwane zachowanie pisz w czasie teraźniejszym, strona bierna, bez "powinien/powinna".
- Nie zadawaj pytań. Generuj tylko raport.
- Jeśli język raportu to EN, pisz cały raport po angielsku. Jeśli PL, pisz po polsku.

Szablon:

**Opis:**

[opis]


**Środowisko:**

[ŚRODOWISKO]


**Przeglądarki:**

[tylko podane linie]


**Kroki do odtworzenia:**

1. [krok]
2. [krok]


**Oczekiwane zachowanie:**

[oczekiwane]


**Załączniki:**
`;
