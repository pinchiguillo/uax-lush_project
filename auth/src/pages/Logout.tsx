import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { authConsumer } from "../consumers/auth";
import { useHandoff } from "./useHandoff";

export function Logout() {
  const navigate = useNavigate();
  const { search } = useHandoff();
  useEffect(() => {
    void authConsumer.logout().then(() => navigate({ pathname: "/login", search }, { replace: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
