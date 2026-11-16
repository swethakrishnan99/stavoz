import { useNavigate } from "react-router";
import { goToMainSite, isDemoSite } from "./site";
import { useAuth } from "../state/authContext";
import { rememberSetupNext } from "./setupNext";

/** "Set up my business": signed out, create an account first; signed in (or no accounts in this build), straight to setup */
export function useStartSetup() {
  const auth = useAuth();
  const navigate = useNavigate();
  return () => {
    if (isDemoSite()) return goToMainSite("/signup"); // the demo site has no accounts
    if (auth.enabled && auth.status !== "signedIn") {
      rememberSetupNext();
      navigate("/signup");
    } else navigate("/start");
  };
}
