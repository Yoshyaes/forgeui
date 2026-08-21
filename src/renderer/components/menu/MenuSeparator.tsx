import { FC } from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'

export const MenuSeparator: FC = () => {
  return (
    <DropdownMenu.Separator className="h-px my-1 mx-2 bg-neutral-700" />
  )
}
