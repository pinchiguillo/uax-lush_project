import { useLocation, useSearchParams } from "react-router-dom";
import { authConsumer } from "../consumers/auth";

// return_to y state viajan en la query por todas las pantallas hasta la entrega.
export function useHandoff() {
  const [params] = useSearchParams();
  const { search } = useLocation();
  return {
    search,
    deliver: (idToken: string) =>
      authConsumer.deliver(idToken, params.get("return_to"), params.get("state")),
  };
}
