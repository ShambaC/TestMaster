import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AuthProvider, RequireAuth } from "./api/auth.tsx";

// Each file below is owned by one area: pages/* (student panel), exam/* (TCS exam UI), admin/* (admin panel).
const Login = lazy(() => import("./pages/Login.tsx"));
const Register = lazy(() => import("./pages/Register.tsx"));
const Dashboard = lazy(() => import("./pages/Dashboard.tsx"));
const Result = lazy(() => import("./pages/Result.tsx"));
const Instructions = lazy(() => import("./exam/Instructions.tsx"));
const ExamScreen = lazy(() => import("./exam/ExamScreen.tsx"));
const AdminLayout = lazy(() => import("./admin/AdminLayout.tsx"));
const TestList = lazy(() => import("./admin/TestList.tsx"));
const TestEditor = lazy(() => import("./admin/TestEditor.tsx"));
const AiImport = lazy(() => import("./admin/AiImport.tsx"));
const Settings = lazy(() => import("./admin/Settings.tsx"));
const Attempts = lazy(() => import("./admin/Attempts.tsx"));
const Users = lazy(() => import("./admin/Users.tsx"));

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={null}>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/" element={<RequireAuth><Dashboard /></RequireAuth>} />
            <Route path="/test/:testId" element={<RequireAuth><Instructions /></RequireAuth>} />
            <Route path="/attempt/:attemptId" element={<RequireAuth><ExamScreen /></RequireAuth>} />
            <Route path="/attempt/:attemptId/result" element={<RequireAuth><Result /></RequireAuth>} />
            <Route path="/admin" element={<RequireAuth admin><AdminLayout /></RequireAuth>}>
              <Route index element={<TestList />} />
              <Route path="tests/:testId" element={<TestEditor />} />
              <Route path="ai" element={<AiImport />} />
              <Route path="settings" element={<Settings />} />
              <Route path="attempts" element={<Attempts />} />
              <Route path="users" element={<Users />} />
            </Route>
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
}
