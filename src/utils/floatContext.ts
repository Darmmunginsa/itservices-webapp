import { createContext, useContext } from 'react'

// อยู่ในหน้าต่างงานลอย → Header ของหน้าย่อยซ่อนตัว · ปุ่ม "ลอย" ไม่แสดงซ้ำ
export const FloatContext = createContext(false)
export const useInFloat = () => useContext(FloatContext)
