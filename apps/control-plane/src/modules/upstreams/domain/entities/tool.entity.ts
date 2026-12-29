import { ErrorRules } from "@vetoflux/errors";
import type { ToolName } from "../../../../shared/domain/value-objects/tool-name.value-object.ts";
import { LabelSources, type LabelSource } from "../enums/label-source.enum.ts";
import { ToolFingerprintStatuses } from "../enums/tool-fingerprint-status.enum.ts";
import { ToolHeldReasons, type ToolHeldReason } from "../enums/tool-held-reason.enum.ts";
import { ToolStatuses, type ToolStatus } from "../enums/tool-status.enum.ts";
import { UpstreamsErrors } from "../errors/upstreams.errors.ts";
import type { ToolFingerprintId } from "../value-objects/tool-fingerprint-id.value-object.ts";
import type { ToolId } from "../value-objects/tool-id.value-object.ts";
import type { ToolLabels, IToolLabelsInput } from "../value-objects/tool-labels.value-object.ts";
import type { UpstreamId } from "../value-objects/upstream-id.value-object.ts";
import type { ToolFingerprint } from "./tool-fingerprint.entity.ts";

interface IToolState {
  id: ToolId;
  upstreamId: UpstreamId;
  name: ToolName;
  title: string | null;
  currentFingerprintId: ToolFingerprintId;
  approvedFingerprintId: ToolFingerprintId | null;
  isDisabled: boolean;
  labels: ToolLabels;
  labelSource: LabelSource;
  firstSeenAt: Date;
  lastSeenAt: Date;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  version: number;
}

export interface IDiscoverToolInput {
  id: ToolId;
  upstreamId: UpstreamId;
  fingerprint: ToolFingerprint;
  labels: ToolLabels;
  now: Date;
}

export type RestoreToolInput = Omit<IToolState, "isDisabled"> & { status: ToolStatus };

export interface IToolSettingsPatch {
  labels?: Partial<IToolLabelsInput>;
  status?: ToolStatus;
}

function copyDate(date: Date): Date;
function copyDate(date: Date | null): Date | null;
function copyDate(date: Date | null): Date | null {
  return date === null ? null : new Date(date.getTime());
}

function hasAnyLabel(labels: Partial<IToolLabelsInput>): boolean {
  return Object.values<boolean | undefined>(labels).some((value) => value !== undefined);
}

export class Tool {
  readonly #state: IToolState;

  private constructor(state: IToolState) {
    this.#state = state;
  }

  static discover(input: IDiscoverToolInput): Tool {
    const { fingerprint } = input;
    if (!fingerprint.toolId.equals(input.id)) {
      throw UpstreamsErrors.fingerprintOfAnotherTool();
    }
    return new Tool({
      id: input.id,
      upstreamId: input.upstreamId,
      name: fingerprint.definition.name,
      title: fingerprint.definition.title,
      currentFingerprintId: fingerprint.id,
      approvedFingerprintId: null,
      isDisabled: false,
      labels: input.labels,
      labelSource: LabelSources.SUGGESTED,
      firstSeenAt: copyDate(input.now),
      lastSeenAt: copyDate(input.now),
      createdAt: copyDate(input.now),
      updatedAt: copyDate(input.now),
      archivedAt: null,
      version: 1,
    });
  }

  static restore(input: RestoreToolInput): Tool {
    const { status, ...rest } = input;
    return new Tool({
      ...rest,
      // Security: a stored "active" is not trusted; it is derived from the approval every time.
      isDisabled: status === ToolStatuses.DISABLED,
      firstSeenAt: copyDate(input.firstSeenAt),
      lastSeenAt: copyDate(input.lastSeenAt),
      createdAt: copyDate(input.createdAt),
      updatedAt: copyDate(input.updatedAt),
      archivedAt: copyDate(input.archivedAt),
    });
  }

  get id(): ToolId {
    return this.#state.id;
  }

  get upstreamId(): UpstreamId {
    return this.#state.upstreamId;
  }

  get name(): ToolName {
    return this.#state.name;
  }

  get title(): string | null {
    return this.#state.title;
  }

  get currentFingerprintId(): ToolFingerprintId {
    return this.#state.currentFingerprintId;
  }

  get approvedFingerprintId(): ToolFingerprintId | null {
    return this.#state.approvedFingerprintId;
  }

  get status(): ToolStatus {
    if (this.#state.isDisabled) {
      return ToolStatuses.DISABLED;
    }
    const approved = this.#state.approvedFingerprintId;
    return approved !== null && approved.equals(this.#state.currentFingerprintId)
      ? ToolStatuses.ACTIVE
      : ToolStatuses.HELD;
  }

  get labels(): ToolLabels {
    return this.#state.labels;
  }

  get labelSource(): LabelSource {
    return this.#state.labelSource;
  }

  get firstSeenAt(): Date {
    return copyDate(this.#state.firstSeenAt);
  }

  get lastSeenAt(): Date {
    return copyDate(this.#state.lastSeenAt);
  }

  get createdAt(): Date {
    return copyDate(this.#state.createdAt);
  }

  get updatedAt(): Date {
    return copyDate(this.#state.updatedAt);
  }

  get archivedAt(): Date | null {
    return copyDate(this.#state.archivedAt);
  }

  get version(): number {
    return this.#state.version;
  }

  isArchived(): boolean {
    return this.#state.archivedAt !== null;
  }

  heldReason(): ToolHeldReason | null {
    if (this.status !== ToolStatuses.HELD) {
      return null;
    }
    return this.#state.approvedFingerprintId === null
      ? ToolHeldReasons.NEW
      : ToolHeldReasons.CHANGED;
  }

  /** Records the definition the upstream serves now; the status follows from the approval. */
  observe(fingerprint: ToolFingerprint, now: Date): void {
    const { name, title } = fingerprint.definition;
    if (!fingerprint.toolId.equals(this.#state.id) || name.value !== this.#state.name.value) {
      throw UpstreamsErrors.fingerprintOfAnotherTool();
    }
    this.#state.lastSeenAt = copyDate(now);
    if (fingerprint.id.equals(this.#state.currentFingerprintId)) {
      return;
    }
    this.#state.currentFingerprintId = fingerprint.id;
    this.#state.title = title;
    this.#touch(now);
  }

  /** True when the upstream went back to a definition that was approved, but is not any more. */
  isBackTo(fingerprint: ToolFingerprint): boolean {
    const { currentFingerprintId, approvedFingerprintId } = this.#state;
    return (
      fingerprint.status === ToolFingerprintStatuses.APPROVED &&
      fingerprint.id.equals(currentFingerprintId) &&
      approvedFingerprintId?.equals(currentFingerprintId) !== true
    );
  }

  approve(fingerprintId: ToolFingerprintId, now: Date): void {
    this.#assertNotArchived();
    // Security: approving an older definition would not cover what the upstream serves now.
    if (!fingerprintId.equals(this.#state.currentFingerprintId)) {
      throw UpstreamsErrors.fingerprintNotCurrent();
    }
    this.#state.approvedFingerprintId = fingerprintId;
    this.#touch(now);
  }

  changeSettings(
    patch: IToolSettingsPatch,
    expectedVersion: number,
    now: Date,
  ): { changedFields: string[] } {
    this.#assertNotArchived();
    if (expectedVersion !== this.#state.version) {
      throw UpstreamsErrors.toolVersionConflict();
    }
    if (patch.status === ToolStatuses.HELD) {
      throw UpstreamsErrors.toolLabelsInvalid("status", ErrorRules.ONE_OF);
    }
    const labelPatch = patch.labels ?? {};
    const labels = this.#state.labels.with(labelPatch);
    const labelSource = hasAnyLabel(labelPatch) ? LabelSources.CONFIRMED : this.#state.labelSource;
    const isDisabled =
      patch.status === undefined ? this.#state.isDisabled : patch.status === ToolStatuses.DISABLED;

    const changedFields = labels.changedFieldsFrom(this.#state.labels);
    if (labelSource !== this.#state.labelSource) changedFields.push("labelSource");
    if (isDisabled !== this.#state.isDisabled) changedFields.push("status");
    if (changedFields.length === 0) {
      return { changedFields };
    }
    this.#state.labels = labels;
    this.#state.labelSource = labelSource;
    this.#state.isDisabled = isDisabled;
    this.#touch(now);
    return { changedFields };
  }

  archive(now: Date): void {
    if (this.isArchived()) {
      return;
    }
    this.#state.archivedAt = copyDate(now);
    this.#touch(now);
  }

  /** Brings back an archived tool that the upstream lists again. */
  restoreListing(now: Date): void {
    if (!this.isArchived()) {
      return;
    }
    this.#state.archivedAt = null;
    this.#touch(now);
  }

  #assertNotArchived(): void {
    if (this.isArchived()) {
      throw UpstreamsErrors.toolNotFound();
    }
  }

  #touch(now: Date): void {
    this.#state.updatedAt = copyDate(now);
    this.#state.version += 1;
  }
}
