const statusEl = document.querySelector("#status");
const suggestionsSection = document.querySelector("#suggestionsSection");
const suggestionsEl = document.querySelector("#suggestions");
const successSection = document.querySelector("#successSection");
const successMsg = document.querySelector("#successMsg");
const noProfileSection = document.querySelector("#noProfileSection");
const fillApprovedBtn = document.querySelector("#fillApproved");
const logApplicationBtn = document.querySelector("#logApplication");

let scannedFields = [];
let suggestions = [];
let savedProfile = {};
let activeTab = null;

// ── Boot ──────────────────────────────────────────────────────────────────────

document.querySelector("#openProfile").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

document.querySelector("#openDashboard").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") });
});

document.querySelector("#goProfile").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

[document.querySelector("#rescan"), document.querySelector("#rescan2")]
  .forEach(btn => btn?.addEventListener("click", boot));

fillApprovedBtn.addEventListener("click", fillApproved);

logApplicationBtn.addEventListener("click", logApplication);

boot();

// ── Main flow ─────────────────────────────────────────────────────────────────

async function boot() {
  showSection(null);
  setStatus("Scanning page…", true);

  try {
    const result = await chrome.storage.local.get("profile");
    savedProfile = result.profile || {};

    if (Object.keys(savedProfile).length === 0) {
      showSection("noProfile");
      setStatus("");
      return;
    }

    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    activeTab = tabs[0];

    if (!activeTab?.id) throw new Error("No active tab.");

    const url = activeTab.url || "";
    const isGoogleForm = url.includes("docs.google.com/forms");
    const isMsForm = url.includes("forms.office.com") || url.includes("forms.microsoft.com");

    const scanFunc = isGoogleForm
      ? scanGoogleFormInPage
      : isMsForm
        ? scanMicrosoftFormInPage
        : scanFormInPage;

    const execResult = await chrome.scripting.executeScript({
      target: { tabId: activeTab.id },
      func: scanFunc
    });

    const scanData = execResult?.[0]?.result;
    if (!scanData) throw new Error("Page scan returned no data.");

    scannedFields = scanData.fields || [];
    prepareSuggestions();

  } catch (err) {
    setStatus("Error: " + err.message);
  }
}

function prepareSuggestions() {
  suggestions = scannedFields
    .map(field => {
      const profileKey = findProfileKey(field);
      return {
        index: field.index,
        profileKey,
        field,
        value: profileKey ? String(savedProfile[profileKey] || "") : ""
      };
    })
    .filter(item => item.profileKey && item.value && field_fillable(item.field));

  if (suggestions.length === 0 && scannedFields.length === 0) {
    setStatus("No form fields found on this page.");
    return;
  }

  if (suggestions.length === 0) {
    setStatus("No profile matches found for the fields on this page.");
    return;
  }

  renderSuggestions();
  showSection("suggestions");
  setStatus(`Found ${suggestions.length} field${suggestions.length !== 1 ? "s" : ""} to fill.`);
}

function field_fillable(field) {
  return field.tag !== "radiogroup";
}

async function fillApproved() {
  if (!activeTab?.id) return;

  const approvedFields = suggestions
    .map((suggestion, i) => {
      const valueEl = document.querySelector(`#suggestion-${i}`);
      const checkEl = document.querySelector(`#approve-${i}`);
      return {
        index: suggestion.index,
        value: valueEl?.value.trim() || "",
        approved: checkEl?.checked || false
      };
    })
    .filter(item => item.approved && item.value);

  if (approvedFields.length === 0) {
    setStatus("Approve at least one field first.");
    return;
  }

  try {
    const execResult = await chrome.scripting.executeScript({
      target: { tabId: activeTab.id },
      func: fillFieldsInPage,
      args: [approvedFields]
    });

    const result = execResult?.[0]?.result;
    if (!result) {
      setStatus("Fill returned no result.");
      return;
    }

    const count = result.filled;
    successMsg.textContent = `Filled ${count} of ${approvedFields.length} fields successfully.`;
    showSection("success");
    setStatus("");

  } catch (err) {
    setStatus("Fill failed: " + err.message);
  }
}

async function logApplication() {
  const storageResult = await chrome.storage.local.get("applications");
  const applications = storageResult.applications || [];

  const url = activeTab?.url || "";
  const title = activeTab?.title || "";

  // Guess company + role from tab title (e.g. "Software Engineer at Acme - Greenhouse")
  const atMatch = title.match(/^(.+?)\s+at\s+(.+?)(?:\s[-|]|$)/i);
  const company = atMatch ? atMatch[2].trim() : guessCompanyFromUrl(url);
  const role = atMatch ? atMatch[1].trim() : title.split(/[-|]/)[0].trim();

  const app = {
    id: crypto.randomUUID(),
    company,
    role,
    platform: guessPlatform(url),
    url,
    date: new Date().toISOString().slice(0, 10),
    status: "applied",
    notes: ""
  };

  applications.unshift(app);
  await chrome.storage.local.set({ applications });

  logApplicationBtn.textContent = "✓ Logged";
  logApplicationBtn.disabled = true;
}

function guessCompanyFromUrl(url) {
  try {
    const hostname = new URL(url).hostname.replace(/^www\./, "");
    return hostname.split(".")[0];
  } catch {
    return "";
  }
}

function guessPlatform(url) {
  if (url.includes("greenhouse.io")) return "Greenhouse";
  if (url.includes("lever.co")) return "Lever";
  if (url.includes("workday.com")) return "Workday";
  if (url.includes("linkedin.com")) return "LinkedIn";
  if (url.includes("docs.google.com/forms")) return "Google Forms";
  if (url.includes("wellfound.com")) return "Wellfound";
  if (url.includes("instahyre.com")) return "Instahyre";
  if (url.includes("naukri.com")) return "Naukri";
  if (url.includes("hirist.com")) return "Hirist";
  return "Other";
}

// ── Render ────────────────────────────────────────────────────────────────────

function renderSuggestions() {
  suggestionsEl.innerHTML = "";

  // Show radio groups as manual dropdowns (not auto-filled)
  scannedFields
    .filter(f => f.tag === "radiogroup")
    .forEach(field => {
      const wrapper = document.createElement("div");
      wrapper.className = "suggestion manual";

      const label = document.createElement("span");
      label.className = "field-label";
      label.textContent = field.question || field.label || "Radio question";

      const select = document.createElement("select");
      select.id = `manual-${field.index}`;
      const empty = document.createElement("option");
      empty.value = "";
      empty.textContent = "Choose manually";
      select.appendChild(empty);

      (field.options || []).forEach(opt => {
        const o = document.createElement("option");
        o.value = opt.value;
        o.textContent = opt.text;
        select.appendChild(o);
      });

      wrapper.append(label, select);
      suggestionsEl.appendChild(wrapper);
    });

  suggestions.forEach((suggestion, i) => {
    const wrapper = document.createElement("div");
    wrapper.className = "suggestion";

    const header = document.createElement("div");
    header.className = "suggestion-header";

    const labelSpan = document.createElement("span");
    labelSpan.className = "field-label";
    labelSpan.textContent = suggestion.field.label || suggestion.field.name || suggestion.field.question || "";

    const keySpan = document.createElement("span");
    keySpan.className = "profile-key";
    keySpan.textContent = suggestion.profileKey;

    header.append(labelSpan, keySpan);

    const input = document.createElement("input");
    input.id = `suggestion-${i}`;
    input.type = "text";
    input.value = suggestion.value;

    const checkLabel = document.createElement("label");
    checkLabel.className = "approve-row";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.id = `approve-${i}`;
    checkbox.checked = true;

    checkLabel.append(checkbox, " Approve");
    wrapper.append(header, input, checkLabel);
    suggestionsEl.appendChild(wrapper);
  });
}

function showSection(name) {
  suggestionsSection.hidden = name !== "suggestions";
  successSection.hidden = name !== "success";
  noProfileSection.hidden = name !== "noProfile";
}

function setStatus(msg, scanning = false) {
  statusEl.textContent = msg;
  statusEl.classList.toggle("scanning", scanning);
}

// ── Field matching ─────────────────────────────────────────────────────────────

function findProfileKey(field) {
  const text = normalize([
    field.question, field.label, field.name, field.id, field.placeholder, field.ariaLabel
  ].join(" "));

  const rules = [
    // Order matters: more specific rules first to avoid false matches
    { key: "firstName",          patterns: ["first name", "given name", "legal first name"] },
    { key: "lastName",           patterns: ["last name", "surname", "family name"] },
    { key: "fullName",           patterns: ["full name", "your name", "candidate name", "applicant name"] },
    { key: "email",              patterns: ["email address", "email id", "email"] },
    { key: "phone",              patterns: ["phone number", "contact number", "mobile number", "phone no", "mobile no", "phone", "mobile", "telephone", "contact"] },
    { key: "city",               patterns: ["current city", "city"] },
    { key: "country",            patterns: ["country"] },
    { key: "linkedin",           patterns: ["linkedin url", "linkedin profile", "linkedin link", "linkedin"] },
    { key: "github",             patterns: ["github url", "github profile", "github link", "github"] },
    { key: "portfolio",          patterns: ["portfolio url", "personal website", "portfolio website", "portfolio"] },
    { key: "currentCompany",     patterns: ["current organization", "current company", "current employer", "organisation", "organization", "employer", "company name", "company"] },
    { key: "currentTitle",       patterns: ["current designation", "current title", "current role", "job title", "designation", "role"] },
    { key: "yearsExperience",    patterns: ["total years of experience", "years of experience", "year of experience", "total experience", "experience in years", "work experience", "how many years"] },
    { key: "expectedSalary",     patterns: ["expected ctc", "expected salary", "salary expectation", "desired ctc", "desired salary", "expected compensation"] },
    { key: "currentSalary",      patterns: ["current ctc", "current salary", "current compensation", "present salary"] },
    { key: "noticePeriod",       patterns: ["notice period", "joining time", "when can you join", "earliest joining", "availability"] },
    { key: "postgradCollege",    patterns: ["postgraduate college", "postgrad college", "post graduation college", "pg college", "masters college", "mba college"] },
    { key: "undergradCollege",   patterns: ["undergraduate college", "undergrad college", "graduation college", "ug college", "bachelor college", "college name", "institution", "university", "college"] },
    { key: "graduationYear",     patterns: ["year of graduation", "graduation year", "passing year", "year of passing", "batch", "pass out year"] },
    { key: "locationPreference", patterns: ["location preference", "preferred location", "preferred city", "work location", "location"] },
    { key: "skills",             patterns: ["key skills", "technical skills", "primary skills", "skills"] }
  ];

  for (const rule of rules) {
    if (rule.patterns.some(p => text.includes(normalize(p)))) {
      return rule.key;
    }
  }

  return null;
}

function normalize(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// ── Page functions (injected via executeScript) ───────────────────────────────

function scanFormInPage() {
  function findLabel(el) {
    // 1. Explicit <label for="id">
    if (el.id) {
      const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lbl) return lbl.innerText.trim();
    }

    // 2. Wrapping <label>
    const parentLabel = el.closest("label");
    if (parentLabel) return parentLabel.innerText.trim();

    // 3. aria-labelledby
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      const text = labelledBy.split(" ")
        .map(id => document.getElementById(id)?.innerText?.trim())
        .filter(Boolean)
        .join(" ");
      if (text) return text;
    }

    // 4. aria-label
    const ariaLabel = el.getAttribute("aria-label");
    if (ariaLabel) return ariaLabel.trim();

    // 5. Walk up to 5 ancestor levels looking for a heading or label-like element
    let node = el.parentElement;
    for (let i = 0; i < 5 && node; i++) {
      const heading = node.querySelector(
        'legend, [role="heading"], h1, h2, h3, h4, label, .question-title, .field-label, .form-label'
      );
      if (heading && heading !== el && !heading.contains(el)) {
        const text = heading.innerText.trim();
        if (text.length > 1 && text.length < 150) return text;
      }
      node = node.parentElement;
    }

    // 6. Previous sibling text
    const prev = el.previousElementSibling;
    if (prev) {
      const text = prev.innerText?.trim();
      if (text && text.length > 1 && text.length < 150) return text;
    }

    return "";
  }

  function isVisible(el) {
    const s = window.getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.display !== "none" && s.visibility !== "hidden" && r.width > 0 && r.height > 0;
  }

  const skipTypes = new Set(["hidden", "submit", "button", "reset", "image", "file"]);
  const elements = [...document.querySelectorAll("input, textarea, select")]
    .filter(el => !skipTypes.has(el.type));

  return {
    pageUrl: window.location.href,
    pageTitle: document.title,
    fields: elements.map((el, index) => ({
      index,
      tag: el.tagName.toLowerCase(),
      type: el.type || null,
      name: el.name || null,
      id: el.id || null,
      placeholder: el.placeholder || null,
      ariaLabel: el.getAttribute("aria-label"),
      required: el.required,
      label: findLabel(el),
      visible: isVisible(el)
    }))
  };
}

function scanMicrosoftFormInPage() {
  const fields = [];

  // MS Forms wraps each question in a div; question text is in a child heading/div
  const questionSelectors = [
    '[data-automation-id="questionItem"]',
    '.question-content',
    '[class*="question-"]',
    'div[role="group"]'
  ];

  function getQuestionText(container) {
    const heading = container.querySelector(
      '[role="heading"], [class*="question-title"], [class*="title"], legend'
    );
    if (heading) {
      // Strip the required asterisk
      return heading.innerText.replace(/\s*\*\s*$/, "").trim();
    }
    return "";
  }

  function isVisible(el) {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  // Try structured scan first
  let containers = [];
  for (const sel of questionSelectors) {
    containers = [...document.querySelectorAll(sel)];
    if (containers.length > 0) break;
  }

  if (containers.length > 0) {
    containers.forEach((container, index) => {
      const questionText = getQuestionText(container);
      const input = container.querySelector(
        'input[type="text"], input[type="email"], input[type="tel"], input[type="url"], input[type="number"], textarea'
      );

      if (input) {
        fields.push({
          index,
          source: "ms-forms",
          question: questionText,
          tag: input.tagName.toLowerCase(),
          type: input.type || null,
          name: input.name || null,
          id: input.id || null,
          placeholder: input.placeholder || null,
          ariaLabel: input.getAttribute("aria-label") || questionText,
          required: Boolean(container.querySelector('[aria-required="true"]') || input.required),
          label: questionText,
          visible: isVisible(input)
        });
      }
    });
  }

  // Fallback: if structured scan found nothing, use improved generic scan
  if (fields.length === 0) {
    return scanFormInPage();
  }

  return { pageUrl: window.location.href, pageTitle: document.title, fields };
}

function scanGoogleFormInPage() {
  const items = [...document.querySelectorAll('div[role="listitem"]')];
  const fields = [];

  items.forEach((item, index) => {
    const heading = item.querySelector('div[role="heading"]')?.innerText?.trim() || "";

    const textInput = item.querySelector(
      'input[type="text"], input[type="email"], input[type="tel"], input[type="url"], textarea'
    );

    if (textInput) {
      fields.push({
        index,
        source: "google-forms",
        question: heading,
        tag: textInput.tagName.toLowerCase(),
        type: textInput.type || null,
        name: textInput.name || null,
        id: textInput.id || null,
        placeholder: textInput.placeholder || null,
        ariaLabel: textInput.getAttribute("aria-label"),
        required: Boolean(item.querySelector('[aria-required="true"]')),
        label: heading,
        visible: true
      });
      return;
    }

    const radioGroup = item.querySelector('div[role="radiogroup"]');
    if (radioGroup) {
      const options = [...radioGroup.querySelectorAll('div[role="radio"]')].map(opt => ({
        value: opt.getAttribute("data-value") || "",
        text: opt.getAttribute("aria-label") || opt.innerText.trim()
      }));
      fields.push({
        index,
        source: "google-forms",
        question: heading,
        tag: "radiogroup",
        type: "radio",
        options,
        required: Boolean(item.querySelector('[aria-required="true"]')),
        label: heading,
        visible: true
      });
    }
  });

  return { pageUrl: window.location.href, pageTitle: document.title, fields };
}

function fillFieldsInPage(fields) {
  const url = window.location.href;
  const isGoogleForm = url.includes("docs.google.com/forms");
  const isMsForm = url.includes("forms.office.com") || url.includes("forms.microsoft.com");

  function setInputValue(input, value) {
    const proto = Object.getPrototypeOf(input);
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    input.focus();
    if (setter) setter.call(input, value);
    else input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.blur();
  }

  if (isGoogleForm) {
    const items = [...document.querySelectorAll('div[role="listitem"]')];
    const results = [];
    for (const item of fields) {
      const listItem = items[item.index];
      if (!listItem) { results.push({ index: item.index, success: false, reason: "listitem not found" }); continue; }
      const input = listItem.querySelector('input[type="text"], input[type="email"], input[type="tel"], input[type="url"], textarea');
      if (!input) { results.push({ index: item.index, success: false, reason: "input not found" }); continue; }
      setInputValue(input, item.value);
      results.push({ index: item.index, value: item.value, actualValue: input.value, success: input.value === item.value });
    }
    return { filled: results.filter(r => r.success).length, results };
  }

  if (isMsForm) {
    const questionSelectors = [
      '[data-automation-id="questionItem"]',
      '.question-content',
      '[class*="question-"]',
      'div[role="group"]'
    ];
    let containers = [];
    for (const sel of questionSelectors) {
      containers = [...document.querySelectorAll(sel)];
      if (containers.length > 0) break;
    }

    if (containers.length > 0) {
      const results = [];
      for (const item of fields) {
        const container = containers[item.index];
        if (!container) { results.push({ index: item.index, success: false, reason: "container not found" }); continue; }
        const input = container.querySelector('input[type="text"], input[type="email"], input[type="tel"], input[type="url"], input[type="number"], textarea');
        if (!input) { results.push({ index: item.index, success: false, reason: "input not found" }); continue; }
        setInputValue(input, item.value);
        results.push({ index: item.index, value: item.value, actualValue: input.value, success: input.value === item.value });
      }
      return { filled: results.filter(r => r.success).length, results };
    }
    // Fall through to generic fill if structure not found
  }

  // Generic fill by flat DOM index
  const skipTypes = new Set(["hidden", "submit", "button", "reset", "image", "file"]);
  const elements = [...document.querySelectorAll("input, textarea, select")]
    .filter(el => !skipTypes.has(el.type));
  const results = [];

  for (const item of fields) {
    const el = elements[item.index];
    if (!el) { results.push({ index: item.index, success: false, reason: "Element not found" }); continue; }

    if (el.tagName.toLowerCase() === "select") {
      el.value = item.value;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    } else {
      setInputValue(el, item.value);
    }

    results.push({ index: item.index, value: item.value, actualValue: el.value, success: el.value === item.value });
  }

  return { filled: results.filter(r => r.success).length, results };
}
