console.log("Job Application Assistant loaded:", window.location.href);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log("Message received:", message.type);

  if (message.type === "SCAN_FORM") {
    const fields = scanFormFields();

    sendResponse({
      success: true,
      pageUrl: window.location.href,
      pageTitle: document.title,
      fields
    });

    return false;
  }

  if (message.type === "FILL_FIELDS") {
    const result = fillFields(message.fields || []);

    console.log("Fill result:", result);

    sendResponse({
      success: true,
      ...result
    });

    return false;
  }

  sendResponse({
    success: false,
    error: `Unknown message type: ${message.type}`
  });

  return false;
});

function scanFormFields() {
  const elements = [
    ...document.querySelectorAll("input, textarea, select")
  ];

  return elements.map((element, index) => ({
    index,
    tag: element.tagName.toLowerCase(),
    type: element.type || null,
    name: element.name || null,
    id: element.id || null,
    placeholder: element.placeholder || null,
    ariaLabel: element.getAttribute("aria-label"),
    required: element.required,
    label: findLabel(element),
    visible: isVisible(element)
  }));
}

function fillFields(fields) {
  const elements = [
    ...document.querySelectorAll("input, textarea, select")
  ];

  const results = [];

  for (const item of fields) {
    const element = elements[item.index];

    if (!element) {
      results.push({
        index: item.index,
        value: item.value,
        success: false,
        reason: "Element not found"
      });

      continue;
    }

    element.focus();
    element.value = item.value;

    element.dispatchEvent(new Event("input", {
      bubbles: true
    }));

    element.dispatchEvent(new Event("change", {
      bubbles: true
    }));

    element.blur();

    results.push({
      index: item.index,
      value: item.value,
      actualValue: element.value,
      success: element.value === item.value
    });
  }

  return {
    filled: results.filter(item => item.success).length,
    results
  };
}

function findLabel(element) {
  if (element.id) {
    const label = document.querySelector(
      `label[for="${CSS.escape(element.id)}"]`
    );

    if (label) {
      return label.innerText.trim();
    }
  }

  const parentLabel = element.closest("label");

  return parentLabel?.innerText.trim() || "";
}

function isVisible(element) {
  const style = window.getComputedStyle(element);
  const rectangle = element.getBoundingClientRect();

  return (
    style.display !== "none" &&
    style.visibility !== "hidden" &&
    rectangle.width > 0 &&
    rectangle.height > 0
  );
}