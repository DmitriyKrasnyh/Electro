import { Link } from "react-router"
import { useCurrentUser } from "../lib/auth"

export default function PhotoPublication({ file }: { file: string }) {
  const admin = useCurrentUser()?.is_admin
  return admin ? (
    <Link className="btn btn-header my-1" to={"/publications?" + new URLSearchParams({ photo: file })}>
      Настроить доступ к фото
    </Link>
  ) : null
}
