import { ref } from "vue";

export const activeContestId = ref<string | null>(null);

export function resetActiveContest(): void {
  activeContestId.value = null;
}
