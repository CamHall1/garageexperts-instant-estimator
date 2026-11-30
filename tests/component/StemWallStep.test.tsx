// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StemWallStep } from "@/components/estimator/steps/StemWallStep";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("StemWallStep navigation", () => {
  it("disables Next until an answer exists", () => {
    render(<StemWallStep initialValue={null} onNext={() => {}} onBack={() => {}} />);
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  });

  it("enables Next with a remembered answer and advances once when clicked", async () => {
    const user = userEvent.setup();
    const onNext = vi.fn();
    render(<StemWallStep initialValue="over_6_to_12" onNext={onNext} onBack={() => {}} />);

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledWith("over_6_to_12");

    await wait(450);
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("advances when the already-selected card is clicked again", async () => {
    const user = userEvent.setup();
    const onNext = vi.fn();
    render(<StemWallStep initialValue="over_6_to_12" onNext={onNext} onBack={() => {}} />);

    await user.click(screen.getByText("More than 6–12 in."));
    await waitFor(() => expect(onNext).toHaveBeenCalledWith("over_6_to_12"));
  });

  it("advances after picking a new card, and Back still works", async () => {
    const user = userEvent.setup();
    const onNext = vi.fn();
    const onBack = vi.fn();
    render(<StemWallStep initialValue={null} onNext={onNext} onBack={onBack} />);

    await user.click(screen.getByText("None"));
    await waitFor(() => expect(onNext).toHaveBeenCalledWith("none"));

    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
