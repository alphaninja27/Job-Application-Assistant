import * as pdfjsLib from "./vendor/pdf.min.mjs";
pdfjsLib.GlobalWorkerOptions.workerSrc =
  chrome.runtime.getURL(
    "vendor/pdf.worker.min.mjs"
  );
console.log("OPTIONS VERSION: profile-v1");

const profileForm =
  document.querySelector("#profileForm");

const statusElement =
  document.querySelector("#status");

const resumeImportInput =
  document.querySelector("#resumeImport");

const extractResumeButton =
  document.querySelector("#extractResume");

const resumeStatusElement =
  document.querySelector("#resumeStatus");

const profileFields = [
  "fullName",
  "firstName",
  "lastName",
  "email",
  "phoneCountry",
  "phone",
  "city",
  "country",
  "currentCompany",
  "currentTitle",
  "yearsExperience",
  "noticePeriod",
  "currentSalary",
  "expectedSalary",
  "undergradCollege",
  "postgradCollege",
  "graduationYear",
  "locationPreference",
  "skills",
  "linkedin",
  "github",
  "portfolio",
  "ageOver18",
  "gender"
];

document.addEventListener(
  "DOMContentLoaded",
  loadProfile
);

profileForm.addEventListener(
  "submit",
  async event => {
    event.preventDefault();

    try {
      const profile = {};

      for (const fieldName of profileFields) {
        const element =
          document.querySelector(`#${fieldName}`);

        if (!element) {
          continue;
        }

        profile[fieldName] =
          element.type === "checkbox"
            ? element.checked
            : element.value.trim();
      }

      await chrome.storage.local.set({
        profile
      });

      console.log("Profile saved:", profile);

      statusElement.textContent =
        "Profile saved successfully on this device.";
    } catch (error) {
      console.error("Profile save failed:", error);

      statusElement.textContent =
        `Could not save profile: ${error.message}`;
    }
  }
);

extractResumeButton.addEventListener(
  "click",
  async () => {
    const file = resumeImportInput.files?.[0];

    if (!file) {
      resumeStatusElement.textContent =
        "Select a PDF resume first.";
      return;
    }

    if (file.type !== "application/pdf") {
      resumeStatusElement.textContent =
        "Please select a valid PDF file.";
      return;
    }

    try {
      resumeStatusElement.textContent =
        "Reading PDF locally...";

      const arrayBuffer = await file.arrayBuffer();

      const text = await extractTextFromPdf(
  arrayBuffer
);


const extractedProfile =
  extractProfileFromResume(text);

      applyExtractedProfile(extractedProfile);

      resumeStatusElement.textContent =
        "Details extracted. Review them, then click Save profile.";
    } catch (error) {
      console.error("PDF extraction failed:", error);

      resumeStatusElement.textContent =
        `Could not extract PDF text: ${error.message}`;
    }
  }
);

async function loadProfile() {
  try {
    const result =
      await chrome.storage.local.get("profile");

    const profile = result.profile || {};

    for (const fieldName of profileFields) {
      const element =
        document.querySelector(`#${fieldName}`);

      if (!element) {
        continue;
      }

      if (element.type === "checkbox") {
        element.checked = Boolean(
          profile[fieldName]
        );
      } else {
        element.value =
          profile[fieldName] || "";
      }
    }

    console.log("Profile loaded:", profile);
  } catch (error) {
    console.error("Profile load failed:", error);

    statusElement.textContent =
      `Could not load profile: ${error.message}`;
  }
}

async function extractTextFromPdf(arrayBuffer) {
  const loadingTask = pdfjsLib.getDocument({
    data: arrayBuffer
  });

  const pdf = await loadingTask.promise;

  const pages = [];

  for (
    let pageNumber = 1;
    pageNumber <= pdf.numPages;
    pageNumber += 1
  ) {
    const page = await pdf.getPage(pageNumber);

    const content =
      await page.getTextContent();

    let pageText = "";

    content.items.forEach(item => {
      if (typeof item.str !== "string") {
        return;
      }

      pageText += item.str;

      if (item.hasEOL) {
        pageText += "\n";
      }
    });

    pages.push(pageText);
  }

  return pages.join("\n");
}

function extractProfileFromResume(text) {
  const normalizedText = text
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ");

  const lines = text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);

  const emailMatch = normalizedText.match(
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i
  );

  const phoneMatch = normalizedText.match(
    /(?:\+91[\s-]?)?(?:0)?[6-9]\d{9}\b/
  );

  // Match full URLs or bare linkedin.com/github.com paths
  const linkedinMatch = normalizedText.match(
    /(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[^\s|,)]+/i
  );

  const githubMatch = normalizedText.match(
    /(?:https?:\/\/)?(?:www\.)?github\.com\/[^\s|,)]+/i
  );

  const portfolioMatch = normalizedText.match(
    /https?:\/\/(?!(?:www\.)?linkedin\.com|(?:www\.)?github\.com)[^\s|,)]+/i
  );

  return {
    fullName: findLikelyName(lines),
    email: emailMatch?.[0] || "",
    phone: cleanIndianPhone(phoneMatch?.[0] || ""),
    phoneCountry: "IN",
    linkedin: cleanUrl(normalizeUrl(linkedinMatch?.[0] || "")),
    github: cleanUrl(normalizeUrl(githubMatch?.[0] || "")),
    portfolio: cleanUrl(portfolioMatch?.[0] || ""),
    currentCompany: findCurrentCompany(lines),
    currentTitle: findCurrentTitle(lines),
    undergradCollege: findCollege(lines, "undergrad"),
    postgradCollege: findCollege(lines, "postgrad"),
    graduationYear: findGraduationYear(lines),
    skills: extractSkills(normalizedText)
  };
}

function normalizeUrl(value) {
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value;
  return "https://" + value;
}

function findLikelyName(lines) {
  const ignoredPatterns =
    /resume|curriculum|vitae|email|phone|linkedin|github|portfolio|experience|education|skills|summary|objective|http|www\.|@|\d{6,}/i;

  const candidateLines = lines.slice(0, 10);

  for (const line of candidateLines) {
    const words = line
      .replace(/[|•·]/g, "")
      .trim()
      .split(/\s+/);

    const isLikelyName =
      words.length >= 2 &&
      words.length <= 4 &&
      /^[A-Za-z][A-Za-z .'-]*$/.test(line) &&
      !ignoredPatterns.test(line);

    if (isLikelyName) {
      return line;
    }
  }

  return "";
}

function findCurrentCompany(lines) {
  const experienceIndex = lines.findIndex(line =>
    /work\s+experience|professional\s+experience|employment\s+history|experience/i.test(line)
  );

  if (experienceIndex === -1) return "";

  const experienceLines = lines.slice(experienceIndex + 1, experienceIndex + 30);

  for (let i = 0; i < experienceLines.length; i++) {
    const line = experienceLines[i];
    const nextLine = experienceLines[i + 1] || "";
    const prevLine = i > 0 ? experienceLines[i - 1] : "";

    const hasDateNearby =
      /\b(19|20)\d{2}\b|\b(present|current|till date)\b/i.test(line) ||
      /\b(19|20)\d{2}\b|\b(present|current|till date)\b/i.test(nextLine) ||
      /\b(19|20)\d{2}\b|\b(present|current|till date)\b/i.test(prevLine);

    const looksLikeCompany =
      line.length >= 2 &&
      line.length <= 80 &&
      !/^(software|frontend|backend|full[- ]stack|data|product|business|marketing|analyst|developer|engineer|intern|manager|associate|senior|junior|lead)\b/i.test(line) &&
      !/resume|curriculum|vitae|email|phone|linkedin|github/i.test(line) &&
      !/^\d/.test(line);

    if (looksLikeCompany && hasDateNearby) {
      return line;
    }
  }

  return "";
}

function findCurrentTitle(lines) {
  const experienceIndex = lines.findIndex(line =>
    /work\s+experience|professional\s+experience|employment\s+history|experience/i.test(line)
  );

  if (experienceIndex === -1) return "";

  const experienceLines = lines.slice(experienceIndex + 1, experienceIndex + 30);

  for (const line of experienceLines) {
    const looksLikeTitle =
      /\b(engineer|developer|analyst|manager|designer|consultant|associate|lead|intern|scientist|architect|specialist)\b/i.test(line) &&
      line.length >= 5 &&
      line.length <= 80 &&
      !/\b(19|20)\d{2}\b/.test(line);

    if (looksLikeTitle) return line;
  }

  return "";
}

function findCollege(lines, level) {
  const eduIndex = lines.findIndex(line =>
    /education|academic|qualification/i.test(line)
  );

  if (eduIndex === -1) return "";

  const eduLines = lines.slice(eduIndex + 1, eduIndex + 30);

  const pgPatterns = /\b(m\.?tech|mba|m\.?sc|m\.?e|master|post.?grad|pg)\b/i;
  const ugPatterns = /\b(b\.?tech|b\.?e|b\.?sc|bachelor|under.?grad|ug|b\.?com|bca|b\.?a)\b/i;

  for (const line of eduLines) {
    if (level === "postgrad" && pgPatterns.test(line)) return line;
    if (level === "undergrad" && ugPatterns.test(line)) return line;
  }

  // Fallback: return first line after Education heading that looks like an institution
  if (level === "undergrad") {
    for (const line of eduLines) {
      if (
        line.length >= 5 &&
        line.length <= 100 &&
        !/^\d/.test(line) &&
        !/^(cgpa|gpa|percentage|grade|score)/i.test(line)
      ) {
        return line;
      }
    }
  }

  return "";
}

function findGraduationYear(lines) {
  const eduIndex = lines.findIndex(line =>
    /education|academic|qualification/i.test(line)
  );

  const searchLines = eduIndex >= 0
    ? lines.slice(eduIndex, eduIndex + 20)
    : lines;

  // Look for a year that follows a UG degree pattern
  for (const line of searchLines) {
    const yearMatch = line.match(/\b(20\d{2}|19\d{2})\b/);
    if (
      yearMatch &&
      /\b(b\.?tech|b\.?e|b\.?sc|bachelor|bca|b\.?com|b\.?a|ug)\b/i.test(line)
    ) {
      return yearMatch[0];
    }
  }

  // Fallback: last 4-digit year in the education section
  for (const line of [...searchLines].reverse()) {
    const yearMatch = line.match(/\b(20\d{2})\b/);
    if (yearMatch) return yearMatch[0];
  }

  return "";
}

function cleanIndianPhone(value) {
  return value
    .replace(/[^\d+]/g, "")
    .replace(/^\+91/, "")
    .replace(/^0/, "");
}

function cleanUrl(value) {
  return value
    .replace(/[),.;]+$/g, "")
    .trim();
}

function extractSkills(text) {
  const knownSkills = [
    "JavaScript",
    "TypeScript",
    "React",
    "Node.js",
    "Node",
    "Express",
    "Python",
    "Java",
    "SQL",
    "MySQL",
    "PostgreSQL",
    "MongoDB",
    "Excel",
    "Power BI",
    "Tableau",
    "AWS",
    "Google Cloud",
    "Docker",
    "Git",
    "HTML",
    "CSS"
  ];

  return knownSkills
    .filter(skill => {
      const escapedSkill = skill.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      );

      return new RegExp(
        `\\b${escapedSkill}\\b`,
        "i"
      ).test(text);
    })
    .join(", ");
}

function applyExtractedProfile(extractedProfile) {
  for (
    const [fieldName, value] of Object.entries(
      extractedProfile
    )
  ) {
    if (!value) {
      continue;
    }

    const element =
      document.querySelector(`#${fieldName}`);

    if (element) {
      element.value = value;
    }
  }

  const nameParts = extractedProfile.fullName
    .trim()
    .split(/\s+/);

  const firstNameElement =
    document.querySelector("#firstName");

  const lastNameElement =
    document.querySelector("#lastName");

  if (
    firstNameElement &&
    !firstNameElement.value &&
    nameParts.length > 0
  ) {
    firstNameElement.value = nameParts[0];
  }

  if (
    lastNameElement &&
    !lastNameElement.value &&
    nameParts.length > 1
  ) {
    lastNameElement.value =
      nameParts.slice(1).join(" ");
  }
}