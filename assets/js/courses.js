import {
  collection,
  getDocs,
  query,
  where
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

import { db } from "./firebase.js";

// Resolve the image path relative to the website root. The default is used
// when a course has no image field or its saved path is empty.
const DEFAULT_COURSE_IMAGE = "assets/images/heroenm.jpg";

function createCourseCard(course) {
  const article = document.createElement("article");
  article.className = "course-card";

  const visual = document.createElement("div");
  visual.className = "course-visual";

  const image = document.createElement("img");
  image.className = "course-visual-image";
  image.src = (course.image || DEFAULT_COURSE_IMAGE).trim();
  image.alt = course.title ? `${course.title} course image` : "TBARC Academy course image";
  image.loading = "lazy";
  image.decoding = "async";
  image.style.display = "block";
  image.style.width = "100%";
  image.style.height = "100%";
  image.style.objectFit = "cover";
  image.addEventListener("error", () => {
    if (image.dataset.fallbackApplied === "true") return;
    image.dataset.fallbackApplied = "true";
    image.src = DEFAULT_COURSE_IMAGE;
  });
  visual.appendChild(image);

  const content = document.createElement("div");
  content.className = "course-card-content";

  const label = document.createElement("p");
  label.className = "eyebrow";
  label.textContent = "TBARC ACADEMY COURSE";

  const title = document.createElement("h3");
  title.textContent = course.title || "Untitled course";

  const description = document.createElement("p");
  description.className = "course-description";
  description.textContent = course.shortDescription || course.description ||
    "Course information will be updated soon.";

  const accessLink = document.createElement("a");
  accessLink.className = "button button-dark";
  accessLink.href = `login.html?course=${encodeURIComponent(course.id)}`;
  accessLink.textContent = "Sign in to access →";

  content.append(label, title, description, accessLink);
  article.append(visual, content);
  return article;
}

async function render(targetId, messageId) {
  const target = document.getElementById(targetId);
  if (!target) return;

  try {
    const coursesQuery = query(
      collection(db, "courses"),
      where("published", "==", true)
    );
    const snapshot = await getDocs(coursesQuery);
    const courses = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));

    courses.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    target.replaceChildren();

    if (courses.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      const heading = document.createElement("h3");
      heading.textContent = "No courses published yet";
      const message = document.createElement("p");
      message.textContent = "New learning opportunities will appear here when announced.";
      empty.append(heading, message);
      target.appendChild(empty);
      return;
    }

    courses.forEach(course => target.appendChild(createCourseCard(course)));
    const status = document.getElementById(messageId);
    if (status) status.textContent = "";
  } catch (error) {
    console.error("Course loading error:", error);
    target.replaceChildren();
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const heading = document.createElement("h3");
    heading.textContent = "Courses temporarily unavailable";
    const message = document.createElement("p");
    message.textContent = "Please refresh the page or contact TBARC Academy.";
    empty.append(heading, message);
    target.appendChild(empty);
    const status = document.getElementById(messageId);
    if (status) status.textContent = "Please check the Firestore public course read permissions.";
  }
}

export { render };
