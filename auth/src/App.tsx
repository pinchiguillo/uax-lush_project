import { Navigate, Route, Routes } from "react-router-dom";
import {
  ExpiredLink,
  ForgotPassword,
  ForgotPasswordSent,
  Login,
  Logout,
  Mfa,
  Register,
  ResetPassword,
  VerifyEmail,
} from "./pages";

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<Login />} />
      <Route path="/logout" element={<Logout />} />
      <Route path="/register" element={<Register />} />
      <Route path="/mfa" element={<Mfa />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/forgot-password/sent" element={<ForgotPasswordSent />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/verify-email" element={<VerifyEmail />} />
      <Route path="/expired-link" element={<ExpiredLink />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
export default App;
