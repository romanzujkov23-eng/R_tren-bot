import { Link } from 'react-router-dom'
import { Card, PageTitle } from '../components/ui'
import Icon from '../components/Icon'

const FULL = [
  { title: 'Главная', text: 'Следующая тренировка по программе. Если тренировка уже идёт, будет кнопка «Продолжить».' },
  {
    title: 'План',
    text: 'Выбери программу из каталога или собери свою. Нажми на упражнение, и увидишь технику и работающие мышцы. Кнопкой «Добавить день в программу» можно добавить в круг дополнительный день: жим лёжа с расчётом весов, кардио или свою тренировку.',
  },
  {
    title: 'Тренировка',
    text: 'Записывай подходы, вес и повторы, для кардио дистанцию. В конце можно оценить самочувствие и оставить заметку.',
  },
  {
    title: 'Календарь',
    text: 'Отмечай дни видом тренировки, смайликом или цветом. В один день помещаются две тренировки и цвет. Нажми на число, и снизу откроется всё, что было в этот день. Значок личной тренировки можно сменить.',
  },
  { title: 'Прогресс', text: 'Четыре вкладки: обзор с графиками и историей, мышцы с картой, замеры веса и цели.' },
  { title: 'Профиль', text: 'Цель на неделю, напоминания и оформление.' },
]

export default function HelpPage() {

  return (
    <div className="space-y-3">
      <Link to="/settings" className="inline-flex items-center gap-1 text-sm text-brand">
        <Icon name="left" size={16} /> Профиль
      </Link>
      <PageTitle>Как пользоваться</PageTitle>

      {FULL.map((i) => (
        <Card key={i.title} className="space-y-1.5">
          <h3 className="font-semibold">{i.title}</h3>
          <p className="text-sm text-hint">{i.text}</p>
        </Card>
      ))}
    </div>
  )
}
