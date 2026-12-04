
import {
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  serverTimestamp,
  query,
  where,
  writeBatch,
  runTransaction
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

import { auth, db } from "./firebase.js";

const byId = (id) => document.getElementById(id);

const accessMessage = byId("accessMessage");
const adminTools = byId("adminTools");
const courseList = byId("courseList");
const participantList = byId("participantList");
const moduleList = byId("managedModuleList");

let courses = [];
let selectedModuleCourse = "";

function status(id, message) {
  const element = byId(id);
  if (element) element.textContent = message;
}

function showError(error) {
  console.error("TBARC Academy error:", error);
  return error?.message || "An unexpected error occurred.";
}

function makeButton(label, className, action) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className || "button button-dark";
  button.textContent = label;
  button.addEventListener("click", action);
  return button;
}

function courseName(courseId) {
  return courses.find(course => course.id === courseId)?.title || courseId;
}

// SIGN OUT
byId("signOut")?.addEventListener("click", async () => {
  await signOut(auth);
  window.location.replace("login.html?admin=1");
});

// COURSE SELECTS
function populateCourseSelects() {
  for (const selectId of [
    "moduleCourse",
    "enrollmentCourse",
    "manageModuleCourse",
    "assessmentCourse"
  ]) {
    const select = byId(selectId);
    if (!select) continue;

    const previous = select.value;
    select.replaceChildren();

    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Select a course";
    select.appendChild(placeholder);

    courses.forEach(course => {
      const option = document.createElement("option");
      option.value = course.id;
      option.textContent =
        `${course.title || "Untitled course"}${course.published ? " · Published" : " · Draft"}`;
      select.appendChild(option);
    });

    if (courses.some(course => course.id === previous)) {
      select.value = previous;
    }
  }

  if (byId("manageModuleCourse")?.value) {
    selectedModuleCourse = byId("manageModuleCourse").value;
  }
}

// ADMIN EDITOR DIALOG
function openDialog(contentBuilder) {
  const dialog = byId("adminEditorDialog");
  const content = byId("adminEditorContent");

  content.replaceChildren();
  contentBuilder(content);

  if (typeof dialog.showModal === "function") {
    dialog.showModal();
  } else {
    dialog.setAttribute("open", "");
  }
}

function closeDialog() {
  const dialog = byId("adminEditorDialog");

  if (dialog?.open) dialog.close();
  else dialog?.removeAttribute("open");
}

function addDialogHeading(root, heading, description) {
  const title = document.createElement("h2");
  title.textContent = heading;
  root.appendChild(title);

  if (description) {
    const text = document.createElement("p");
    text.className = "panel-help";
    text.textContent = description;
    root.appendChild(text);
  }
}

function addField(root, labelText, id, value, type = "text") {
  const label = document.createElement("label");
  label.textContent = labelText;

  let input;

  if (type === "textarea") {
    input = document.createElement("textarea");
  } else if (type === "select") {
    input = document.createElement("select");

    [["false", "Draft"], ["true", "Published"]].forEach(([v, text]) => {
      const option = document.createElement("option");
      option.value = v;
      option.textContent = text;
      input.appendChild(option);
    });
  } else {
    input = document.createElement("input");
    input.type = type;
  }

  input.id = id;
  input.value = value ?? "";

  label.appendChild(input);
  root.appendChild(label);

  return input;
}

function addDialogActions(root, onSave, saveLabel = "Save changes") {
  const actions = document.createElement("div");
  actions.className = "dialog-actions";

  const save = makeButton(saveLabel, "button button-dark", onSave);
  save.type = "button";

  const cancel = makeButton(
    "Cancel",
    "button button-light",
    closeDialog
  );
  cancel.type = "button";

  actions.append(save, cancel);
  root.appendChild(actions);

  return save;
}

// ASSESSMENT PANEL — question manager
let assessmentQuestions = [];
let assessmentCourseId = "";
let assessmentEditingQuestionId = "";
let assessmentVisible = false;
let assessmentSettings = { preEnabled: false, postEnabled: false, hideDuringCourse: true };

function resetAssessmentQuestionForm() {
  byId("assessmentQuestionForm")?.reset();
  byId("assessmentQuestionMarks").value = "1";
  byId("assessmentSaveQuestion").textContent = "＋ Add question";
  byId("assessmentCancelEdit").hidden = true;
  assessmentEditingQuestionId = "";
}

function renderAssessmentQuestions() {
  const list = byId("assessmentQuestionList");
  const count = byId("assessmentQuestionCount");
  if (!list || !count) return;
  list.replaceChildren();
  count.textContent = `${assessmentQuestions.length} question${assessmentQuestions.length === 1 ? "" : "s"} · ${assessmentQuestions.reduce((sum, q) => sum + Number(q.marks || 1), 0)} total marks`;
  if (!assessmentQuestions.length) {
    const empty = document.createElement("p");
    empty.className = "panel-help";
    empty.textContent = "No questions added yet. Use the form above to create the first question.";
    list.appendChild(empty);
  }
  assessmentQuestions.forEach((question, index) => {
    const item = document.createElement("div");
    item.className = "assessment-question-item";
    const info = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = `${index + 1}. ${question.text}`;
    const detail = document.createElement("small");
    const correct = String.fromCharCode(65 + Number(question.correctOption || 0));
    detail.textContent = `Correct answer: Option ${correct} · ${question.marks || 1} mark(s)`;
    info.append(title, detail);
    const actions = document.createElement("div");
    actions.className = "assessment-question-actions";
    actions.append(
      makeButton("Edit", "", () => editAssessmentQuestion(question.id)),
      makeButton("Remove", "", () => removeAssessmentQuestion(question.id))
    );
    item.append(info, actions);
    list.appendChild(item);
  });
  const toggle = byId("assessmentVisibilityToggle");
  if (toggle) toggle.disabled = assessmentQuestions.length === 0;
  updateAssessmentVisibilityUI();
}

function updateAssessmentVisibilityUI() {
  const label = byId("assessmentVisibilityText");
  const button = byId("assessmentVisibilityToggle");
  if (label) label.textContent = assessmentVisible ? "Published — participants can access the assessment when participant-side assessment support is enabled." : "Hidden from participants";
  if (button) button.textContent = assessmentVisible ? "Hide assessment" : "Publish assessment";
}

async function loadAssessment(courseId) {
  assessmentCourseId = courseId;
  assessmentQuestions = [];
  assessmentVisible = false;
  assessmentSettings = { preEnabled: false, postEnabled: false, hideDuringCourse: true };
  resetAssessmentQuestionForm();
  updateAssessmentSettingsUI();
  const manager = byId("assessmentQuestionManager");
  const summary = byId("assessmentCourseSummary");
  if (!courseId) {
    if (manager) manager.hidden = true;
    if (summary) summary.textContent = "Select a course to begin setting up its assessment.";
    renderAssessmentQuestions();
    return;
  }
  if (manager) manager.hidden = false;
  const course = courses.find(item => item.id === courseId);
  if (summary) summary.textContent = course
    ? `Selected: ${course.title || "Untitled course"}. Both tests will use this saved question set.`
    : "The selected course could not be found. Refresh the page and try again.";
  status("assessmentQuestionStatus", "Loading assessment…");
  try {
    const snap = await getDoc(doc(db, "courseTests", courseId));
    if (snap.exists()) {
      const data = snap.data();
      assessmentQuestions = Array.isArray(data.questions) ? data.questions : [];
      assessmentVisible = data.visible === true;
      assessmentSettings = {
        preEnabled: data.preEnabled === true,
        postEnabled: data.postEnabled === true,
        hideDuringCourse: data.hideDuringCourse !== false
      };
    }
    updateAssessmentSettingsUI();
    renderAssessmentQuestions();
    status("assessmentQuestionStatus", assessmentQuestions.length ? "Assessment loaded." : "Add your first question.");
  } catch (error) {
    status("assessmentQuestionStatus", `Could not load assessment: ${showError(error)}`);
  }
}

function editAssessmentQuestion(questionId) {
  const question = assessmentQuestions.find(item => item.id === questionId);
  if (!question) return;
  assessmentEditingQuestionId = questionId;
  byId("assessmentQuestionText").value = question.text || "";
  byId("assessmentOptionA").value = question.options?.[0] || "";
  byId("assessmentOptionB").value = question.options?.[1] || "";
  byId("assessmentOptionC").value = question.options?.[2] || "";
  byId("assessmentOptionD").value = question.options?.[3] || "";
  byId("assessmentCorrectOption").value = String(question.correctOption ?? 0);
  byId("assessmentQuestionMarks").value = String(question.marks || 1);
  byId("assessmentSaveQuestion").textContent = "Save question";
  byId("assessmentCancelEdit").hidden = false;
  byId("assessmentQuestionText").focus();
}

async function persistAssessment(message) {
  if (!assessmentCourseId) throw new Error("Select a course first.");
  await setDoc(doc(db, "courseTests", assessmentCourseId), {
    courseId: assessmentCourseId,
    questions: assessmentQuestions,
    visible: assessmentVisible,
    preEnabled: assessmentSettings.preEnabled,
    postEnabled: assessmentSettings.postEnabled,
    hideDuringCourse: assessmentSettings.hideDuringCourse,
    updatedAt: serverTimestamp()
  }, { merge: true });
  renderAssessmentQuestions();
  status("assessmentQuestionStatus", message);
}

async function removeAssessmentQuestion(questionId) {
  const question = assessmentQuestions.find(item => item.id === questionId);
  if (!question || !window.confirm("Remove this question from the assessment?")) return;
  const previous = assessmentQuestions;
  assessmentQuestions = assessmentQuestions.filter(item => item.id !== questionId);
  try {
    await persistAssessment("Question removed.");
    if (!assessmentQuestions.length) {
      assessmentVisible = false;
      await persistAssessment("Question removed. Assessment is now hidden because it has no questions.");
    }
  } catch (error) {
    assessmentQuestions = previous;
    renderAssessmentQuestions();
    status("assessmentQuestionStatus", `Could not remove question: ${showError(error)}`);
  }
}

function updateAssessmentSettingsUI() {
  const pre = byId("assessmentPreEnabled");
  const post = byId("assessmentPostEnabled");
  const hide = byId("assessmentHideDuringCourse");
  if (pre) pre.checked = assessmentSettings.preEnabled;
  if (post) post.checked = assessmentSettings.postEnabled;
  if (hide) hide.checked = assessmentSettings.hideDuringCourse;
}

byId("assessmentSaveSettings")?.addEventListener("click", async () => {
  if (!assessmentCourseId) return status("assessmentSettingsStatus", "Select a course first.");
  const button = byId("assessmentSaveSettings");
  button.disabled = true;
  const previous = { ...assessmentSettings };
  assessmentSettings = {
    preEnabled: byId("assessmentPreEnabled").checked,
    postEnabled: byId("assessmentPostEnabled").checked,
    hideDuringCourse: byId("assessmentHideDuringCourse").checked
  };
  try {
    await persistAssessment("Assessment settings saved.");
    status("assessmentSettingsStatus", "Settings saved successfully.");
  } catch (error) {
    assessmentSettings = previous;
    updateAssessmentSettingsUI();
    status("assessmentSettingsStatus", `Could not save settings: ${showError(error)}`);
  } finally {
    button.disabled = false;
  }
});

byId("assessmentCourse")?.addEventListener("change", () => loadAssessment(byId("assessmentCourse").value));
byId("assessmentCancelEdit")?.addEventListener("click", resetAssessmentQuestionForm);
byId("assessmentQuestionForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const button = byId("assessmentSaveQuestion");
  button.disabled = true;
  try {
    if (!assessmentCourseId) throw new Error("Select a course first.");
    const text = byId("assessmentQuestionText").value.trim();
    const options = ["A", "B", "C", "D"].map(letter => byId(`assessmentOption${letter}`).value.trim());
    const marks = Number(byId("assessmentQuestionMarks").value);
    const correctOption = Number(byId("assessmentCorrectOption").value);
    if (!text || options.some(option => !option)) throw new Error("Enter the question and all four answer options.");
    if (!Number.isInteger(marks) || marks < 1 || marks > 100) throw new Error("Marks must be a whole number from 1 to 100.");
    const id = assessmentEditingQuestionId || (crypto.randomUUID ? crypto.randomUUID() : `q_${Date.now()}_${Math.random().toString(36).slice(2,8)}`);
    const question = { id, text, options, correctOption, marks };
    if (assessmentEditingQuestionId) assessmentQuestions = assessmentQuestions.map(item => item.id === id ? question : item);
    else assessmentQuestions = [...assessmentQuestions, question];
    await persistAssessment(assessmentEditingQuestionId ? "Question updated." : "Question added.");
    resetAssessmentQuestionForm();
  } catch (error) {
    status("assessmentQuestionStatus", `Could not save question: ${showError(error)}`);
  } finally {
    button.disabled = false;
  }
});

byId("assessmentVisibilityToggle")?.addEventListener("click", async () => {
  if (!assessmentQuestions.length) return;
  const next = !assessmentVisible;
  const button = byId("assessmentVisibilityToggle");
  button.disabled = true;
  try {
    assessmentVisible = next;
    await persistAssessment(next ? "Assessment published." : "Assessment hidden.");
  } catch (error) {
    assessmentVisible = !next;
    updateAssessmentVisibilityUI();
    status("assessmentQuestionStatus", `Could not update visibility: ${showError(error)}`);
  } finally {
    button.disabled = false;
  }
});

// COURSE LIST
async function loadCourses() {
  const snap = await getDocs(collection(db, "courses"));

  courses = snap.docs.map(item => ({
    id: item.id,
    ...item.data()
  }));

  courses.sort((a, b) =>
    (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)
  );

  courseList.replaceChildren();

  if (!courses.length) {
    const empty = document.createElement("p");
    empty.className = "panel-help";
    empty.textContent = "No courses created yet.";
    courseList.appendChild(empty);
  }

  courses.forEach(course => {
    const item = document.createElement("div");
    item.className = "admin-item";

    const info = document.createElement("div");

    const title = document.createElement("strong");
    title.textContent = course.title || "Untitled course";

    const description = document.createElement("small");
    const scheduleText = [course.scheduledDate, course.scheduledTime]
      .filter(Boolean)
      .join(" · ");
    description.textContent = [
      scheduleText || "Schedule not set",
      course.shortDescription || "No short description"
    ].join(" — ");

    info.append(title, description);

    const actions = document.createElement("div");

    const badge = document.createElement("span");
    badge.className = "admin-badge";
    badge.textContent = course.published ? "Published" : "Draft";

    const edit = makeButton(
      "Edit",
      "button button-light",
      () => editCourse(course)
    );

    const preview = makeButton(
      "Preview",
      "button button-light",
      () => previewCourse(course)
    );

    const publish = makeButton(
      course.published ? "Unpublish" : "Publish",
      "button button-dark",
      () => toggleCoursePublication(course)
    );

    const remove = makeButton(
      "Delete",
      "button button-dark danger-button",
      () => deleteCourse(course)
    );

    actions.append(badge, edit, preview, publish, remove);
    item.append(info, actions);
    courseList.appendChild(item);
  });

  populateCourseSelects();

  if (selectedModuleCourse) {
    byId("manageModuleCourse").value = selectedModuleCourse;
    await loadManagedModules(selectedModuleCourse);
  }
}

// EDIT COURSE — keep the course form concise
function editCourse(course) {
  openDialog(root => {
    addDialogHeading(root, "Edit course", "Update the course title, schedule and short description.");

    const title = addField(root, "Course title", "editCourseTitle", course.title || "");
    const date = addField(root, "Scheduled date", "editCourseScheduledDate", course.scheduledDate || "", "date");
    const time = addField(root, "Time", "editCourseScheduledTime", course.scheduledTime || "", "time");
    const shortDescription = addField(root, "Short description", "editCourseShortDescription", course.shortDescription || "", "textarea");

    addDialogActions(root, async () => {
      const save = root.querySelector(".dialog-actions button");
      save.disabled = true;
      try {
        if (!title.value.trim()) throw new Error("Please enter a course title.");
        if (!date.value) throw new Error("Please select the scheduled date.");
        if (!time.value) throw new Error("Please select the course time.");
        if (!shortDescription.value.trim()) throw new Error("Please enter a short description.");

        await updateDoc(doc(db, "courses", course.id), {
          title: title.value.trim(),
          scheduledDate: date.value,
          scheduledTime: time.value,
          shortDescription: shortDescription.value.trim(),
          updatedAt: serverTimestamp()
        });

        closeDialog();
        status("courseStatus", "Course updated successfully.");
        await loadCourses();
      } catch (error) {
        status("courseStatus", `Could not update course: ${showError(error)}`);
        save.disabled = false;
      }
    });
  });
}

// PUBLISH / UNPUBLISH COURSE
async function toggleCoursePublication(course) {
  const next = !course.published;

  const prompt = next
    ? `Publish "${course.title}"? It will become visible on the public Courses page.`
    : `Unpublish "${course.title}"? It will no longer be publicly listed and participant access to its course page will be blocked.`;

  if (!window.confirm(prompt)) return;

  try {
    await updateDoc(doc(db, "courses", course.id), {
      published: next,
      updatedAt: serverTimestamp()
    });

    status(
      "courseStatus",
      next ? "Course published." : "Course unpublished."
    );

    await loadCourses();

  } catch (error) {
    status(
      "courseStatus",
      `Could not change publication status: ${showError(error)}`
    );
  }
}

// DELETE COURSE
async function deleteCourse(course) {
  const confirmed = window.confirm(
    `Delete the course "${course.title}" and all its modules? This cannot be undone.`
  );

  if (!confirmed) return;

  try {
    const participantsSnap = await getDocs(
      collection(db, "participants")
    );

    const assigned = participantsSnap.docs.some(
      p => p.data().courseId === course.id
    );

    if (assigned) {
      throw new Error(
        "This course has participant assignments. Revoke or reassign access before deleting it."
      );
    }

    const modulesSnap = await getDocs(
      query(
        collection(db, "modules"),
        where("courseId", "==", course.id)
      )
    );

    const batch = writeBatch(db);

    modulesSnap.docs.forEach(moduleDoc => {
      batch.delete(moduleDoc.ref);
    });

    batch.delete(doc(db, "courses", course.id));

    await batch.commit();

    status("courseStatus", "Course and its modules deleted.");
    await loadCourses();

  } catch (error) {
    status(
      "courseStatus",
      `Could not delete course: ${showError(error)}`
    );
  }
}

// PREVIEW COURSE
async function previewCourse(course) {
  try {
    const modulesSnap = await getDocs(
      query(
        collection(db, "modules"),
        where("courseId", "==", course.id)
      )
    );

    const modules = modulesSnap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.order || 0) - (b.order || 0));

    openDialog(root => {
      addDialogHeading(
        root,
        `Preview: ${course.title || "Untitled course"}`,
        `${course.published ? "Published course" : "Draft preview"} · ${modules.length} module(s)`
      );

      if (course.image) {
        const image = document.createElement("img");
        image.src = course.image;
        image.alt = course.title || "Course image";
        image.style.width = "100%";
        image.style.maxHeight = "220px";
        image.style.objectFit = "cover";
        image.style.borderRadius = "12px";
        root.appendChild(image);
      }

      const addDetail = (label, value) => {
        if (!value) return;

        const paragraph = document.createElement("p");
        const strong = document.createElement("strong");

        strong.textContent = `${label}: `;
        paragraph.append(
          strong,
          document.createTextNode(value)
        );

        root.appendChild(paragraph);
      };

      addDetail("Scheduled date", course.scheduledDate);
      addDetail("Time", course.scheduledTime);
      addDetail("Short description", course.shortDescription);

      const description = document.createElement("p");
      description.textContent =
        course.description || "No course description added.";

      root.appendChild(description);

      const addList = (heading, values) => {
        if (!values || !values.length) return;

        const title = document.createElement("h3");
        title.textContent = heading;
        root.appendChild(title);

        const list = document.createElement("ul");

        values.forEach(value => {
          const item = document.createElement("li");
          item.textContent = value;
          list.appendChild(item);
        });

        root.appendChild(list);
      };

      const objectives = Array.isArray(course.objectives)
        ? course.objectives
        : (course.objectives || "").split("\n").filter(Boolean);

      const syllabus = Array.isArray(course.syllabus)
        ? course.syllabus
        : (course.syllabus || "").split("\n").filter(Boolean);

      addList("Learning objectives", objectives);
      addList("Syllabus", syllabus);

      const moduleHeading = document.createElement("h3");
      moduleHeading.textContent = "Course modules";
      root.appendChild(moduleHeading);

      if (!modules.length) {
        const empty = document.createElement("p");
        empty.className = "panel-help";
        empty.textContent = "No modules have been added yet.";
        root.appendChild(empty);
      }

      modules.forEach(module => {
        const card = document.createElement("div");
        card.className = "preview-module";

        const heading = document.createElement("h3");
        heading.textContent =
          `${module.order || ""}. ${module.title || "Untitled module"}`;

        const detail = document.createElement("p");
        detail.textContent =
          `${module.description || ""} · ${module.published ? "Published" : "Draft"}`;

        card.append(heading, detail);

        const embed = driveEmbedUrl(module.videoUrl || "");

        if (embed) {
          const frame = document.createElement("iframe");
          frame.src = embed;
          frame.title = module.title || "Course video preview";
          frame.loading = "lazy";
          frame.allow =
            "autoplay; encrypted-media; picture-in-picture";
          frame.allowFullscreen = true;
          card.appendChild(frame);
        }

        root.appendChild(card);
      });

      const actions = document.createElement("div");
      actions.className = "dialog-actions";

      actions.appendChild(
        makeButton("Close preview", "button button-dark", closeDialog)
      );

      root.appendChild(actions);
    });

  } catch (error) {
    status(
      "courseStatus",
      `Could not preview course: ${showError(error)}`
    );
  }
}

// MODULE MANAGEMENT
byId("manageModuleCourse")?.addEventListener("change", async event => {
  selectedModuleCourse = event.target.value;
  await loadManagedModules(selectedModuleCourse);
});

async function loadManagedModules(courseId) {
  if (!moduleList) return;

  moduleList.replaceChildren();

  if (!courseId) {
    const note = document.createElement("p");
    note.className = "panel-help";
    note.textContent = "Select a course to manage its modules.";
    moduleList.appendChild(note);
    return;
  }

  try {
    const snap = await getDocs(
      query(
        collection(db, "modules"),
        where("courseId", "==", courseId)
      )
    );

    const modules = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.order || 0) - (b.order || 0));

    if (!modules.length) {
      const empty = document.createElement("p");
      empty.className = "panel-help";
      empty.textContent = "No modules have been added to this course.";
      moduleList.appendChild(empty);
      return;
    }

    modules.forEach(module => {
      const item = document.createElement("div");
      item.className = "admin-item";

      const info = document.createElement("div");

      const title = document.createElement("strong");
      title.textContent =
        `${module.order || ""}. ${module.title || "Untitled module"}`;

      const desc = document.createElement("small");
      desc.textContent = module.description || "No description";

      info.append(title, desc);

      const actions = document.createElement("div");

      const badge = document.createElement("span");
      badge.className = "admin-badge";
      badge.textContent = module.published ? "Published" : "Draft";

      actions.append(
        badge,
        makeButton(
          "Edit",
          "button button-light",
          () => editModule(module)
        ),
        makeButton(
          "Preview",
          "button button-light",
          () => previewModule(module)
        ),
        makeButton(
          module.published ? "Unpublish" : "Publish",
          "button button-dark",
          () => toggleModulePublication(module)
        ),
        makeButton(
          "Delete",
          "button button-dark danger-button",
          () => deleteModule(module)
        )
      );

      item.append(info, actions);
      moduleList.appendChild(item);
    });

  } catch (error) {
    status(
      "managedModuleStatus",
      `Could not load modules: ${showError(error)}`
    );
  }
}

// EDIT MODULE
function editModule(module) {
  openDialog(root => {
    addDialogHeading(
      root,
      "Edit module",
      `Course: ${courseName(module.courseId)}`
    );

    const title = addField(
      root, "Module title", "editModuleTitle",
      module.title || ""
    );

    const description = addField(
      root, "Description", "editModuleDescription",
      module.description || "", "textarea"
    );

    const video = addField(
      root, "Google Drive video URL", "editModuleVideo",
      module.videoUrl || "", "url"
    );

    const order = addField(
      root, "Display order", "editModuleOrder",
      String(module.order || 1), "number"
    );

    order.min = "1";

    const published = addField(
      root, "Publication status", "editModulePublished",
      String(module.published === true), "select"
    );

    addDialogActions(root, async () => {
      const save = root.querySelector(".dialog-actions button");
      save.disabled = true;

      try {
        const parsed = new URL(video.value.trim());

        if (!["drive.google.com", "docs.google.com"].includes(parsed.hostname)) {
          throw new Error("Enter a valid Google Drive video URL.");
        }

        if (
          !Number.isInteger(Number(order.value)) ||
          Number(order.value) < 1
        ) {
          throw new Error("Display order must be a positive whole number.");
        }

        await updateDoc(doc(db, "modules", module.id), {
          title: title.value.trim(),
          description: description.value.trim(),
          videoUrl: video.value.trim(),
          order: Number(order.value),
          published: published.value === "true",
          updatedAt: serverTimestamp()
        });

        closeDialog();

        status("managedModuleStatus", "Module updated successfully.");

        await loadManagedModules(module.courseId);

      } catch (error) {
        status(
          "managedModuleStatus",
          `Could not update module: ${showError(error)}`
        );

        save.disabled = false;
      }
    });
  });
}

// GOOGLE DRIVE VIDEO URL
function driveEmbedUrl(url) {
  try {
    const parsed = new URL(url);

    if (parsed.hostname === "drive.google.com") {
      const match = parsed.pathname.match(/\/file\/d\/([^/]+)/);

      if (match) {
        return `https://drive.google.com/file/d/${match[1]}/preview`;
      }

      const id = parsed.searchParams.get("id");

      if (id) {
        return `https://drive.google.com/file/d/${id}/preview`;
      }
    }

    if (parsed.hostname === "docs.google.com") return url;

  } catch {}

  return null;
}

// PREVIEW MODULE
function previewModule(module) {
  openDialog(root => {
    addDialogHeading(
      root,
      module.title || "Module preview",
      courseName(module.courseId)
    );

    const description = document.createElement("p");
    description.textContent = module.description || "";
    root.appendChild(description);

    const embed = driveEmbedUrl(module.videoUrl || "");

    if (embed) {
      const frame = document.createElement("iframe");
      frame.src = embed;
      frame.title = module.title || "Module video preview";
      frame.allow =
        "autoplay; encrypted-media; picture-in-picture";
      frame.allowFullscreen = true;
      root.appendChild(frame);

    } else {
      const note = document.createElement("p");
      note.textContent = "No valid Drive video link is available.";
      root.appendChild(note);
    }

    const actions = document.createElement("div");
    actions.className = "dialog-actions";

    actions.appendChild(
      makeButton("Close preview", "button button-dark", closeDialog)
    );

    root.appendChild(actions);
  });
}

// PUBLISH / UNPUBLISH MODULE
async function toggleModulePublication(module) {
  const next = !module.published;

  if (
    !window.confirm(
      `${next ? "Publish" : "Unpublish"} module "${module.title}"?`
    )
  ) return;

  try {
    await updateDoc(doc(db, "modules", module.id), {
      published: next,
      updatedAt: serverTimestamp()
    });

    status(
      "managedModuleStatus",
      next ? "Module published." : "Module unpublished."
    );

    await loadManagedModules(module.courseId);

  } catch (error) {
    status(
      "managedModuleStatus",
      `Could not change module status: ${showError(error)}`
    );
  }
}

// DELETE MODULE
async function deleteModule(module) {
  if (
    !window.confirm(
      `Delete module "${module.title}"? This cannot be undone.`
    )
  ) return;

  try {
    await deleteDoc(doc(db, "modules", module.id));

    status("managedModuleStatus", "Module deleted.");

    await loadManagedModules(module.courseId);

  } catch (error) {
    status(
      "managedModuleStatus",
      `Could not delete module: ${showError(error)}`
    );
  }
}

// LOAD PARTICIPANTS — ENROLMENT HISTORY AND COURSE PROGRESS
async function loadParticipants() {
  participantList.replaceChildren();

  const [participantsSnap, enrollmentsSnap, modulesSnap, progressSnap] = await Promise.all([
    getDocs(collection(db, "participants")),
    getDocs(collection(db, "enrollments")),
    getDocs(collection(db, "modules")),
    getDocs(collection(db, "progress"))
  ]);

  if (participantsSnap.empty) {
    const empty = document.createElement("p");
    empty.className = "panel-help";
    empty.textContent = "No participant records found.";
    participantList.appendChild(empty);
    return;
  }

  const enrollmentsByUid = new Map();
  enrollmentsSnap.docs.forEach(enrollmentDoc => {
    const enrollment = enrollmentDoc.data();
    if (!enrollment.uid) return;
    if (!enrollmentsByUid.has(enrollment.uid)) enrollmentsByUid.set(enrollment.uid, []);
    enrollmentsByUid.get(enrollment.uid).push({ id: enrollmentDoc.id, ...enrollment });
  });

  const modulesByCourse = new Map();
  modulesSnap.docs.forEach(moduleDoc => {
    const module = moduleDoc.data();
    if (!module.published || !module.courseId) return;
    if (!modulesByCourse.has(module.courseId)) modulesByCourse.set(module.courseId, []);
    modulesByCourse.get(module.courseId).push({ id: moduleDoc.id, ...module });
  });

  const completedByUidCourse = new Map();
  progressSnap.docs.forEach(progressDoc => {
    const progress = progressDoc.data();
    if (progress.completed !== true || !progress.uid || !progress.courseId || !progress.moduleId) return;
    const key = `${progress.uid}_${progress.courseId}`;
    if (!completedByUidCourse.has(key)) completedByUidCourse.set(key, new Set());
    completedByUidCourse.get(key).add(progress.moduleId);
  });

  function openParticipantProgress(participant, uid, courseId, courseModules, completedSet, completedCount, percent) {
    openDialog(root => {
      addDialogHeading(
        root,
        "Participant progress",
        `${participant.name || participant.email || uid} · ${courseName(courseId)}`
      );

      const summary = document.createElement("div");
      summary.className = "participant-progress-summary";
      const score = document.createElement("strong");
      score.textContent = `${percent}%`;
      const count = document.createElement("span");
      count.textContent = `${completedCount} of ${courseModules.length} published modules completed`;
      const track = document.createElement("div");
      track.className = "participant-progress-track";
      const fill = document.createElement("div");
      fill.className = "participant-progress-fill";
      fill.style.width = `${percent}%`;
      track.appendChild(fill);
      summary.append(score, count, track);
      root.appendChild(summary);

      const heading = document.createElement("h3");
      heading.className = "participant-module-heading";
      heading.textContent = "Module-by-module progress";
      root.appendChild(heading);

      const list = document.createElement("div");
      list.className = "participant-module-progress-list";
      courseModules
        .slice()
        .sort((a, b) => Number(a.order || a.moduleNumber || 0) - Number(b.order || b.moduleNumber || 0))
        .forEach((module, index) => {
          const row = document.createElement("div");
          row.className = "participant-module-progress-row";
          const moduleInfo = document.createElement("div");
          const moduleTitle = document.createElement("strong");
          const number = module.order || module.moduleNumber || index + 1;
          moduleTitle.textContent = `Module ${number}: ${module.title || module.name || "Untitled module"}`;
          const moduleStatus = document.createElement("small");
          const isComplete = completedSet.has(module.id);
          moduleStatus.textContent = isComplete ? "Completed" : "Not completed";
          moduleStatus.className = isComplete ? "module-state-complete" : "module-state-pending";
          moduleInfo.append(moduleTitle, moduleStatus);
          const state = document.createElement("span");
          state.className = isComplete ? "module-state-icon complete" : "module-state-icon pending";
          state.textContent = isComplete ? "✓" : "–";
          row.append(moduleInfo, state);
          list.appendChild(row);
        });
      root.appendChild(list);

      const close = makeButton("Close", "button button-dark", closeDialog);
      close.type = "button";
      const actions = document.createElement("div");
      actions.className = "dialog-actions";
      actions.appendChild(close);
      root.appendChild(actions);
    });
  }

  for (const participantDoc of participantsSnap.docs) {
    const participant = participantDoc.data();
    const uid = participantDoc.id;
    const history = enrollmentsByUid.get(uid) || [];
    const activeCourseId = participant.courseId || "";
    const activeEnrollment = history.find(enrollment =>
      enrollment.courseId === activeCourseId && enrollment.status === "approved"
    );

    const item = document.createElement("div");
    item.className = "admin-item participant-admin-item";
    const info = document.createElement("div");
    info.className = "participant-admin-info";
    const name = document.createElement("strong");
    name.textContent = participant.name || participant.email || uid;
    const details = document.createElement("small");
    details.textContent = participant.email || uid;
    const courseDetails = document.createElement("small");
    courseDetails.textContent = activeEnrollment
      ? `Active course: ${courseName(activeCourseId)}`
      : "No active course";
    info.append(name, details, courseDetails);

    let readyForCompletion = false;
    let courseModules = [];
    let completedSet = new Set();
    let completedCount = 0;
    let percent = 0;

    if (activeEnrollment) {
      courseModules = modulesByCourse.get(activeCourseId) || [];
      completedSet = completedByUidCourse.get(`${uid}_${activeCourseId}`) || new Set();
      completedCount = courseModules.filter(module => completedSet.has(module.id)).length;
      percent = courseModules.length ? Math.round(completedCount / courseModules.length * 100) : 0;

      const progressWrap = document.createElement("div");
      progressWrap.className = "participant-progress-inline";
      const progressTop = document.createElement("div");
      progressTop.className = "participant-progress-inline-top";
      const progressLabel = document.createElement("span");
      progressLabel.textContent = "Course progress";
      const progressValue = document.createElement("strong");
      progressValue.textContent = courseModules.length ? `${percent}%` : "—";
      progressTop.append(progressLabel, progressValue);
      const track = document.createElement("div");
      track.className = "participant-progress-track";
      const fill = document.createElement("div");
      fill.className = "participant-progress-fill";
      fill.style.width = `${percent}%`;
      track.appendChild(fill);
      const progressCount = document.createElement("small");
      progressCount.textContent = courseModules.length
        ? `${completedCount} of ${courseModules.length} modules completed`
        : "No published modules";
      progressWrap.append(progressTop, track, progressCount);
      info.appendChild(progressWrap);

      readyForCompletion = courseModules.length > 0 && completedCount === courseModules.length;
      if (readyForCompletion) {
        const readyLine = document.createElement("small");
        readyLine.className = "participant-awaiting-confirmation";
        readyLine.textContent = "All published modules completed — awaiting admin confirmation";
        info.appendChild(readyLine);
      }
    }

    history.slice().sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)).forEach(enrollment => {
      const historyLine = document.createElement("small");
      const statusLabel = { approved: "Active", completed: "Completed", revoked: "Revoked" }[enrollment.status] || enrollment.status || "Unknown";
      historyLine.textContent = `${courseName(enrollment.courseId)} — ${statusLabel}`;
      info.appendChild(historyLine);
    });

    const actions = document.createElement("div");
    actions.className = "participant-admin-actions";
    const badge = document.createElement("span");
    badge.className = "admin-badge";
    badge.textContent = activeEnrollment ? "Active course" : "No active course";
    actions.appendChild(badge);

    if (activeEnrollment) {
      actions.appendChild(makeButton("View progress", "button button-light", () =>
        openParticipantProgress(participant, uid, activeCourseId, courseModules, completedSet, completedCount, percent)
      ));
    }

    if (activeEnrollment && readyForCompletion) {
      actions.appendChild(makeButton("Mark course as completed", "button button-dark", async () => {
        const confirmed = window.confirm(`Confirm that ${participant.name || participant.email || uid} has completed ${courseName(activeCourseId)}? This will close the enrolment and release their active course assignment.`);
        if (!confirmed) return;
        try {
          await runTransaction(db, async transaction => {
            const participantRef = doc(db, "participants", uid);
            const enrollmentRef = doc(db, "enrollments", `${uid}_${activeCourseId}`);
            const [freshParticipant, freshEnrollment] = await Promise.all([
              transaction.get(participantRef),
              transaction.get(enrollmentRef)
            ]);
            if (!freshParticipant.exists() || freshParticipant.data().courseId !== activeCourseId) {
              throw new Error("The participant's active course has changed. Refresh and try again.");
            }
            if (!freshEnrollment.exists() || freshEnrollment.data().status !== "approved") {
              throw new Error("This enrolment is no longer active.");
            }
            transaction.update(enrollmentRef, {
              status: "completed",
              completedAt: serverTimestamp(),
              completedBy: auth.currentUser.uid
            });
            transaction.update(participantRef, {
              courseId: deleteField(),
              updatedAt: serverTimestamp()
            });
          });
          status("participantListStatus", `Course completion confirmed for ${participant.name || participant.email || uid}. Their enrolment history and progress have been retained.`);
          await loadParticipants();
        } catch (error) {
          status("participantListStatus", `Could not confirm course completion: ${showError(error)}`);
        }
      }));
    }

    if (activeEnrollment) {
      actions.appendChild(makeButton("Revoke access", "button button-dark", async () => {
        const confirmed = window.confirm(`Revoke access to ${courseName(activeCourseId)} for ${participant.name || participant.email || uid}? The enrolment history will be retained.`);
        if (!confirmed) return;
        try {
          await runTransaction(db, async transaction => {
            const participantRef = doc(db, "participants", uid);
            const enrollmentRef = doc(db, "enrollments", `${uid}_${activeCourseId}`);
            const [freshParticipant, freshEnrollment] = await Promise.all([
              transaction.get(participantRef), transaction.get(enrollmentRef)
            ]);
            if (!freshParticipant.exists() || freshParticipant.data().courseId !== activeCourseId) {
              throw new Error("The participant's active course has changed. Refresh and try again.");
            }
            if (!freshEnrollment.exists() || freshEnrollment.data().status !== "approved") {
              throw new Error("This enrolment is no longer active.");
            }
            transaction.update(enrollmentRef, { status: "revoked", revokedAt: serverTimestamp() });
            transaction.update(participantRef, { courseId: deleteField(), updatedAt: serverTimestamp() });
          });
          status("participantListStatus", "Access revoked. Previous enrolment history has been retained.");
          await loadParticipants();
        } catch (error) {
          status("participantListStatus", `Could not revoke access: ${showError(error)}`);
        }
      }));
    }

    item.append(info, actions);
    participantList.appendChild(item);
  }
}

// VERIFY ADMIN
onAuthStateChanged(auth, async user => {
  if (!user) {
    window.location.replace("login.html?admin=1");
    return;
  }

  byId("adminIdentity").textContent =
    `${user.displayName || "Administrator"} · ${user.email || ""}`;

  try {
    const adminRecord = await getDoc(
      doc(db, "admins", user.uid)
    );

    if (
      !adminRecord.exists() ||
      adminRecord.data().role !== "admin"
    ) {
      accessMessage.hidden = false;

      accessMessage.textContent =
        "This account is not registered as a TBARC Academy administrator. Please sign out and use the authorised email/password account.";

      return;
    }

    adminTools.hidden = false;

    await loadCourses();
    await loadManagedModules("");
    await loadParticipants();

  } catch (error) {
    console.error(error);

    accessMessage.hidden = false;

    accessMessage.textContent =
      "Could not verify administrator access. Check Firestore rules and your internet connection.";
  }
});

// CREATE COURSE — only the requested basic course information
let requestedCoursePublish = false;

byId("publishCourseNow")?.addEventListener("click", () => {
  requestedCoursePublish = true;
  byId("courseForm")?.requestSubmit();
});

byId("courseForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  const button = event.submitter || byId("courseForm").querySelector('button[type="submit"]');
  if (button) button.disabled = true;

  status("courseStatus", "Saving course…");

  try {
    const title = byId("courseTitle").value.trim();
    const shortDescription = byId("courseShortDescription").value.trim();
    const scheduledDate = byId("courseScheduledDate").value;
    const scheduledTime = byId("courseScheduledTime").value;

    if (!title) throw new Error("Please enter a course title.");
    if (!scheduledDate) throw new Error("Please select the scheduled date.");
    if (!scheduledTime) throw new Error("Please select the course time.");
    if (!shortDescription) throw new Error("Please enter a short course description.");

    const published = requestedCoursePublish;
    await addDoc(collection(db, "courses"), {
      title,
      scheduledDate,
      scheduledTime,
      shortDescription,
      published,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    byId("courseForm").reset();
    requestedCoursePublish = false;

    status(
      "courseStatus",
      published ? "Course created and published." : "Course saved as draft."
    );

    await loadCourses();

  } catch (error) {
    status("courseStatus", `Could not create course: ${showError(error)}`);
  } finally {
    if (button) button.disabled = false;
    requestedCoursePublish = false;
  }
});

// CREATE MODULE — NEW MODULES DEFAULT TO DRAFT
byId("moduleForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  const button = event.submitter;
  button.disabled = true;

  status("moduleStatus", "Saving module…");

  try {
    const courseId = byId("moduleCourse").value;
    const title = byId("moduleTitle").value.trim();
    const description = byId("moduleDescription").value.trim();
    const videoUrl = byId("moduleVideoUrl").value.trim();
    const order = Number(byId("moduleOrder").value);
    const published =
      byId("modulePublished").value === "true";

    if (!courseId) {
      throw new Error("Please select a course.");
    }

    if (!Number.isInteger(order) || order < 1) {
      throw new Error("Enter a valid module order.");
    }

    const parsed = new URL(videoUrl);

    if (!["drive.google.com", "docs.google.com"].includes(parsed.hostname)) {
      throw new Error("Please enter a Google Drive video URL.");
    }

    await addDoc(collection(db, "modules"), {
      courseId,
      title,
      description,
      videoUrl,
      order,
      published,
      createdAt: serverTimestamp()
    });

    byId("moduleForm").reset();
    byId("moduleOrder").value = 1;
    byId("modulePublished").value = "false";

    status("moduleStatus", "Module saved successfully.");

    selectedModuleCourse = courseId;
    byId("manageModuleCourse").value = courseId;

    await loadManagedModules(courseId);

  } catch (error) {
    status(
      "moduleStatus",
      `Could not save module: ${showError(error)}`
    );

  } finally {
    button.disabled = false;
  }
});

// APPROVE PARTICIPANT — ENFORCE ONE ACTIVE COURSE PER PARTICIPANT
byId("enrollmentForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  const button = event.submitter;
  button.disabled = true;

  status("enrollmentStatus", "Checking existing enrolment…");

  try {
    const uid = byId("participantUid").value.trim();
    const email = byId("participantEmail").value.trim().toLowerCase();
    const name = byId("participantName").value.trim();
    const courseId = byId("enrollmentCourse").value;

    if (!uid || !courseId || !email || !name) {
      throw new Error("Complete all participant details.");
    }

    const course = courses.find(c => c.id === courseId);

    if (!course) {
      throw new Error("Selected course could not be found.");
    }

    const participantRef = doc(db, "participants", uid);
    const enrollmentRef = doc(db, "enrollments", `${uid}_${courseId}`);

    await runTransaction(db, async transaction => {
      const [participantSnap, enrollmentSnap] = await Promise.all([
        transaction.get(participantRef),
        transaction.get(enrollmentRef)
      ]);

      const existingParticipant = participantSnap.exists()
        ? participantSnap.data()
        : {};

      const currentCourseId = existingParticipant.courseId || "";

      if (currentCourseId && currentCourseId !== courseId) {
        const currentEnrollmentRef = doc(
          db, "enrollments", `${uid}_${currentCourseId}`
        );
        const currentEnrollmentSnap = await transaction.get(currentEnrollmentRef);

        if (
          currentEnrollmentSnap.exists() &&
          currentEnrollmentSnap.data().status === "approved"
        ) {
          throw new Error(
            `This participant is already actively enrolled in "${courseName(currentCourseId)}". They can join another course only after completing it or after you revoke the current access.`
          );
        }
      }

      if (
        enrollmentSnap.exists() &&
        enrollmentSnap.data().status === "approved" &&
        currentCourseId !== courseId
      ) {
        throw new Error(
          "This participant already has an approved enrolment for this course. Check the participant record before proceeding."
        );
      }

      transaction.set(
        participantRef,
        {
          uid,
          email,
          name,
          courseId,
          updatedAt: serverTimestamp(),
          ...(participantSnap.exists()
            ? {}
            : { createdAt: serverTimestamp() })
        },
        { merge: true }
      );

      transaction.set(
        enrollmentRef,
        {
          uid,
          email,
          courseId,
          status: "approved",
          createdAt: enrollmentSnap.exists() &&
            enrollmentSnap.data().createdAt
              ? enrollmentSnap.data().createdAt
              : serverTimestamp(),
          approvedAt: serverTimestamp()
        },
        { merge: true }
      );
    });

    byId("enrollmentForm").reset();

    status(
      "enrollmentStatus",
      `One-course access approved for ${name} — ${course.title}.`
    );

    await loadParticipants();

  } catch (error) {
    status(
      "enrollmentStatus",
      `Could not approve participant: ${showError(error)}`
    );

  } finally {
    button.disabled = false;
  }
});
