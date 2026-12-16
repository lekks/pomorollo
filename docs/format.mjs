export function duration(ms) {
  const seconds = Math.floor(Math.abs(ms) / 1000);
  const clock = [Math.floor(seconds / 60), seconds % 60].map((part) => String(part).padStart(2, "0")).join(":");
  return ms < 0 ? "-" + clock : clock;
}
