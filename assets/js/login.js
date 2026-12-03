
import {
  signInWithPopup,
  signInWithEmailAndPassword,
  setPersistence,
  browserLocalPersistence,
  signOut
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  doc,
  getDoc
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

import {
  auth,
  db,
  googleProvider
} from "./firebase.js";

const googleSignIn = document.getElementById("googleSignIn");
const adminLoginForm = document.getElementById("adminLoginForm");
const adminEmail = document.getElementById("adminEmail");
const adminPassword = document.getElementById("adminPassword");
const adminSignIn = document.getElementById("adminSignIn");
const loginMessage = document.getElementById("loginMessage");

const loginTitle = document.getElementById("loginTitle");
const loginDescription = document.getElementById("loginDescription");
const loginLabel = document.getElementById("loginLabel");
const loginSecureNote = document.getElementById("loginSecureNote");

const params = new URLSearchParams(window.location.search);
const adminMode = params.get("admin") === "1";
const selectedCourseId = params.get("course");

function showMessage(message) {
  loginMessage.textContent = message;
}

function setBusy(button, busy, busyText, normalText) {
  button.disabled = busy;
  button.textContent = busy ? busyText : normalText;
}

// CONFIGURE LOGIN MODE
if (adminMode && !selectedCourseId) {
  loginLabel.textContent = "ADMINISTRATION";
  loginTitle.textContent = "Admin Login";
  loginDescription.textContent =
    "Sign in using your authorised administrator email and password.";
  loginSecureNote.textContent =
    "Only authorised TBARC Academy administrators can access the dashboard.";

  adminLoginForm.hidden = false;
  googleSignIn.hidden = true;

} else if (!adminMode && selectedCourseId) {
  loginLabel.textContent = "PARTICIPANT AREA";
  loginTitle.textContent = "Welcome back";
  loginDescription.textContent =
    "Sign in using the Google account registered for this course.";
  loginSecureNote.textContent =
    "Only approved participants enrolled in this course can access its content.";

  adminLoginForm.hidden = true;
  googleSignIn.hidden = false;

} else {
  loginLabel.textContent = "LOGIN REQUIRED";
  loginTitle.textContent = "Invalid login link";
  loginDescription.textContent =
    "Please return to the TBARC Academy homepage and select a valid login option.";
  loginSecureNote.textContent = "";

  adminLoginForm.hidden = true;
  googleSignIn.hidden = true;
  showMessage("Please select a course or use the administrator login.");
}

// ADMIN LOGIN — EMAIL AND PASSWORD
adminLoginForm.addEventListener("submit", async event => {
  event.preventDefault();

  if (!adminMode || selectedCourseId) {
    showMessage("Invalid administrator login request.");
    return;
  }

  const email = adminEmail.value.trim().toLowerCase();
  const password = adminPassword.value;

  if (!email || !password) {
    showMessage("Enter your administrator email address and password.");
    return;
  }

  setBusy(adminSignIn, true, "Signing in…", "Admin Sign In");
  showMessage("Verifying administrator credentials…");

  try {
    await setPersistence(auth, browserLocalPersistence);

    const credential = await signInWithEmailAndPassword(
      auth,
      email,
      password
    );

    const user = credential.user;

    const adminSnap = await getDoc(
      doc(db, "admins", user.uid)
    );

    const isAdmin =
      adminSnap.exists() &&
      adminSnap.data().role === "admin";

    if (!isAdmin) {
      await signOut(auth);

      showMessage(
        "Access denied. This account is not authorised as a TBARC Academy administrator."
      );

      return;
    }

    showMessage("Administrator verified. Opening dashboard…");
    window.location.replace("dashboard.html");

  } catch (error) {
    console.error("Administrator login error:", error);

    const messages = {
      "auth/invalid-credential":
        "Incorrect email address or password.",
      "auth/invalid-email":
        "Enter a valid email address.",
      "auth/user-disabled":
        "This administrator account has been disabled.",
      "auth/too-many-requests":
        "Too many attempts. Please wait and try again."
    };

    showMessage(
      messages[error.code] ||
      error.message ||
      "Administrator sign-in failed. Please try again."
    );

  } finally {
    setBusy(adminSignIn, false, "Signing in…", "Admin Sign In");
  }
});

// PARTICIPANT LOGIN — GOOGLE ACCOUNT
googleSignIn.addEventListener("click", async () => {
  if (adminMode || !selectedCourseId) {
    showMessage("Invalid participant login request. Please select a course.");
    return;
  }

  googleSignIn.disabled = true;
  showMessage("Signing in with Google…");

  try {
    await setPersistence(auth, browserLocalPersistence);

    const result = await signInWithPopup(auth, googleProvider);
    const user = result.user;

    const signedInEmail =
      (user.email || "").trim().toLowerCase();

    // Administrators must use email/password login.
    const adminSnap = await getDoc(
      doc(db, "admins", user.uid)
    );

    const isAdmin =
      adminSnap.exists() &&
      adminSnap.data().role === "admin";

    if (isAdmin) {
      showMessage(
        "This is an administrator account. Please use Admin Login."
      );

      await signOut(auth);
      return;
    }

    // Verify published course.
    const courseSnap = await getDoc(
      doc(db, "courses", selectedCourseId)
    );

    if (
      !courseSnap.exists() ||
      courseSnap.data().published !== true
    ) {
      showMessage(
        "This course is currently unavailable. Please return to the courses page."
      );

      await signOut(auth);
      return;
    }

    // Verify participant record.
    const participantSnap = await getDoc(
      doc(db, "participants", user.uid)
    );

    if (!participantSnap.exists()) {
      showMessage(
        "You are not registered as a participant. Kindly contact the administrator."
      );

      await signOut(auth);
      return;
    }

    const participant = participantSnap.data();

    // Verify registered email.
    const registeredEmail =
      (participant.email || "").trim().toLowerCase();

    if (
      !registeredEmail ||
      registeredEmail !== signedInEmail
    ) {
      showMessage(
        "The Google account does not match your registered email address."
      );

      await signOut(auth);
      return;
    }

    // Current system supports one assigned course.
    const assignedCourseId = participant.courseId;

    if (!assignedCourseId) {
      showMessage(
        "No course has been assigned to your account. Please contact the administrator."
      );

      await signOut(auth);
      return;
    }

    if (assignedCourseId !== selectedCourseId) {
      showMessage(
        "You are not enrolled in this course. Please select the course assigned to your account."
      );

      await signOut(auth);
      return;
    }

    // Verify approved enrollment.
    const enrollmentSnap = await getDoc(
      doc(
        db,
        "enrollments",
        `${user.uid}_${selectedCourseId}`
      )
    );

    if (!enrollmentSnap.exists()) {
      showMessage(
        "Your course enrollment could not be verified. Please contact the administrator."
      );

      await signOut(auth);
      return;
    }

    const enrollment = enrollmentSnap.data();

    const enrollmentEmail =
      (enrollment.email || "").trim().toLowerCase();

    if (
      enrollment.status !== "approved" ||
      enrollmentEmail !== signedInEmail
    ) {
      showMessage(
        "Your enrollment is not approved. Please contact the administrator."
      );

      await signOut(auth);
      return;
    }

    showMessage("Access verified. Opening your course…");
    window.location.replace("my-course.html");

  } catch (error) {
    console.error("Participant login error:", error);

    if (error.code === "auth/popup-closed-by-user") {
      showMessage("Sign-in was cancelled. Please try again.");
    } else {
      showMessage(
        error.message || "Google sign-in failed. Please try again."
      );
    }

  } finally {
    googleSignIn.disabled = false;
  }
});
