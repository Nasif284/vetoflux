import { useQuery } from "@tanstack/react-query";
import { homeQueryKeys } from "./query-keys.ts";
import { useHomeService } from "./use-home-service.ts";

export function useMe() {
  const homeService = useHomeService();

  return useQuery({
    queryKey: homeQueryKeys.me,
    queryFn: ({ signal }) => homeService.fetchMe(signal),
  });
}
