import { delay } from "marginnote"

/** 在下一项开始前检查，避免 continue 绕过检查。未超预算时不创建 Promise。 */
export function createScanBudget(): () => Promise<void> | undefined {
  let started = Date.now()
  let visited = 0
  return () => {
    // 快速批次至少做 4ms 有效工作，避免定时器等待比扫描本身还长。
    // 单卡较慢时不等凑满 40 项，最迟在累计 8ms 后的下一个边界让出。
    const elapsed = Date.now() - started
    if (elapsed < 8 && (visited < 40 || elapsed < 4)) {
      visited++
      return
    }
    // 通过宿主的单次定时器让出事件循环，等待时间不计入下一片。
    return delay(0.001).then(() => {
      started = Date.now()
      visited = 1
    })
  }
}
