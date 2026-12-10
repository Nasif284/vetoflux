import { useQuery } from "@tanstack/react-query";
import { useHttpClient } from "../../auth/index.ts";
import { fetchMe } from "../api.ts";
import { homeQueryKeys } from "./query-keys.ts";

export function useMe() {
  const httpClient = useHttpClient();

  return useQuery({
    queryKey: homeQueryKeys.me,
    queryFn: () => fetchMe(httpClient),
  });
}
