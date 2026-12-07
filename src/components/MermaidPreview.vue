<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";

const props = defineProps<{ code: string; title?: string }>();

const inlineElement = ref<HTMLDivElement | null>(null);
const expandedElement = ref<HTMLDivElement | null>(null);
const errorMessage = ref("");
const expanded = ref(false);
const expandButton = ref<HTMLButtonElement | null>(null);
const closeButton = ref<HTMLButtonElement | null>(null);
let renderVersion = 0;
let previousBodyOverflow = "";

async function render(): Promise<void> {
  const version = ++renderVersion;
  errorMessage.value = "";
  await nextTick();
  const targets = [inlineElement.value, expandedElement.value].filter(
    (target): target is HTMLDivElement => target !== null,
  );
  if (!targets.length) return;

  try {
    const { default: mermaid } = await import("mermaid");
    if (version !== renderVersion) return;
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict" });
    for (const target of targets) {
      if (version !== renderVersion) return;
      target.removeAttribute("data-processed");
      target.textContent = props.code;
      await mermaid.run({ nodes: [target] });
    }
  } catch {
    if (version === renderVersion) {
      errorMessage.value = "Não foi possível renderizar este mapa mental.";
    }
  }
}

function openExpanded(): void {
  previousBodyOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";
  expanded.value = true;
  void nextTick(() => closeButton.value?.focus());
}

function closeExpanded(): void {
  if (!expanded.value) return;
  expanded.value = false;
  document.body.style.overflow = previousBodyOverflow;
  void nextTick(() => expandButton.value?.focus());
}

function handleKeydown(event: KeyboardEvent): void {
  if (!expanded.value) return;
  if (event.key === "Escape") {
    closeExpanded();
  } else if (event.key === "Tab") {
    event.preventDefault();
    closeButton.value?.focus();
  }
}

watch([() => props.code, expanded], render, { immediate: true });
onMounted(() => window.addEventListener("keydown", handleKeydown));
onBeforeUnmount(() => {
  window.removeEventListener("keydown", handleKeydown);
  if (expanded.value) document.body.style.overflow = previousBodyOverflow;
});
</script>

<template>
  <div class="mindmap-preview">
    <p v-if="errorMessage" class="mindmap-preview-error" role="alert">
      {{ errorMessage }}
    </p>
    <div class="mindmap-preview-toolbar">
      <button
        ref="expandButton"
        class="secondary-button mindmap-expand-button"
        type="button"
        aria-haspopup="dialog"
        @click="openExpanded"
      >
        <span class="material-symbols-rounded" aria-hidden="true">
          open_in_full
        </span>
        Expandir mapa
      </button>
    </div>
    <div ref="inlineElement" class="mindmap-preview-canvas mermaid" />
    <Teleport to="body">
      <Transition name="mindmap-modal">
        <div
          v-if="expanded"
          class="mindmap-modal-backdrop"
          @click.self="closeExpanded"
        >
          <section
            class="mindmap-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mindmap-modal-title"
          >
            <header class="mindmap-modal-heading">
              <h2 id="mindmap-modal-title">
                {{ props.title ?? "Mapa mental" }}
              </h2>
              <button
                ref="closeButton"
                class="icon-action"
                type="button"
                aria-label="Fechar mapa mental"
                title="Fechar mapa mental"
                @click="closeExpanded"
              >
                <span class="material-symbols-rounded" aria-hidden="true">
                  close
                </span>
              </button>
            </header>
            <p v-if="errorMessage" class="mindmap-preview-error" role="alert">
              {{ errorMessage }}
            </p>
            <div
              ref="expandedElement"
              class="mindmap-preview-canvas mindmap-preview-canvas--expanded mermaid"
            />
          </section>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.mindmap-preview {
  max-width: 100%;
  padding: 12px;
  border: 1px solid var(--color-border);
  border-radius: 9px;
  background: #fff;
}

.mindmap-preview-toolbar {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 8px;
}

.mindmap-expand-button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 5px 9px;
  font-size: 12px;
}

.mindmap-preview-canvas {
  max-width: 100%;
  overflow: auto;
}

.mindmap-preview :deep(svg) {
  display: block;
  width: 100%;
  max-width: 100%;
  height: auto;
}

.mindmap-modal-backdrop {
  position: fixed;
  z-index: 1200;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 20px;
  background: rgb(7 20 24 / 72%);
}

.mindmap-modal-card {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: 12px;
  width: min(1200px, 100%);
  max-height: min(92vh, 1000px);
  padding: 18px;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: 14px;
  background: var(--color-surface, #fff);
  box-shadow: 0 24px 80px rgb(0 0 0 / 30%);
}

.mindmap-modal-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.mindmap-modal-heading h2 {
  margin: 0;
  color: var(--color-ink);
  font-size: 18px;
}

.mindmap-preview-canvas--expanded {
  width: 100%;
  min-height: 0;
  max-height: calc(92vh - 100px);
  padding: 12px;
  border: 1px solid var(--color-border);
  border-radius: 9px;
  background: #fff;
}

.mindmap-preview-canvas--expanded :deep(svg) {
  display: block;
  width: 100%;
  max-height: calc(92vh - 140px);
  height: auto;
}

.mindmap-preview-error {
  margin: 0 0 8px;
  color: var(--color-danger);
  font-size: 12px;
}

.mindmap-modal-enter-active,
.mindmap-modal-leave-active {
  transition: opacity 160ms ease;
}

.mindmap-modal-enter-from,
.mindmap-modal-leave-to {
  opacity: 0;
}

@media (max-width: 640px) {
  .mindmap-modal-backdrop {
    padding: 8px;
  }

  .mindmap-modal-card {
    max-height: 96vh;
    padding: 12px;
  }
}
</style>
